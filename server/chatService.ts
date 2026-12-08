import { getLocalizedDateTime, trySolveNaturalLanguageMath } from './atlasTools.ts';
import {
  addMemory,
  addMessage,
  addQaKnowledge,
  deleteMemory,
  type GroundingSource,
  listMemories,
  listMessages,
  listQaKnowledge,
  listTrainingIntents,
  searchMemories,
  searchQaKnowledge,
  type ThreadRecord,
  updateThread,
  upsertTrainingIntent,
} from './database.ts';
import { normalizeText, tokenizeWords } from './localVector.ts';
import { solveMathQuery } from './mathEngine.ts';
import { classifyIntent, ensureSeededAndTrained, trainAtlasNetwork } from './neuralBrain.ts';

export interface StreamCallbacks {
  onMeta: (meta: { memoriesUsed: string[]; userMessageId: number }) => void;
  onTool: (tool: { name: string; label: string }) => void;
  onChunk: (text: string) => void;
  onDone: (payload: {
    assistantMessageId: number;
    groundingSources: GroundingSource[];
    memoriesLearned: string[];
    memoriesForgotten: number;
    toolsUsed: string[];
    updatedTitle?: string;
    retrained?: boolean;
  }) => void;
  onError: (err: unknown) => void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function emitChunkedText(text: string, onChunk: (chunk: string) => void): Promise<void> {
  const words = text.split(/(\s+)/);
  let buffer = '';
  for (let i = 0; i < words.length; i++) {
    buffer += words[i];
    if (buffer.length >= 20 || i === words.length - 1) {
      onChunk(buffer);
      buffer = '';
      await sleep(10);
    }
  }
}

function buildThreadTitle(userText: string): string {
  const clean = userText.replace(/\s+/g, ' ').trim();
  if (clean.length <= 40) return clean;
  return `${clean.slice(0, 38).trim()}…`;
}

// --- Typo-Tolerant Fuzzy Word Matcher ---

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

const COMMON_NON_TYPO_WORDS = new Set([
  'hola', 'estas', 'esta', 'este', 'esto', 'como', 'para', 'pero', 'todo', 'nada', 'algo',
  'bien', 'mal', 'mas', 'muy', 'nos', 'soy', 'eres', 'tiene', 'puedes', 'quiero', 'quiere',
  'tengo', 'sabes', 'haces', 'hacer', 'dime', 'cuando', 'donde', 'quien', 'cual', 'porque',
]);

function hasFuzzyWord(words: string[], targets: string[]): boolean {
  for (const w of words) {
    for (const t of targets) {
      if (w === t) return true;
      if (COMMON_NON_TYPO_WORDS.has(w)) continue;
      const maxD = t.length >= 8 ? 2 : t.length >= 6 ? 1 : 0;
      if (maxD > 0 && w[0] === t[0] && editDistance(w, t) <= maxD) return true;
    }
  }
  return false;
}

function getRememberedUserName(): string | null {
  const mems = listMemories(30);
  for (const m of mems) {
    const match = /^El usuario se llama ([a-zA-ZáéíóúñÁÉÍÓÚÑ\s]{2,30})$/i.exec(m.content);
    if (match && match[1]) return match[1].trim();
  }
  return null;
}

// --- 1. Interactive Teaching & Memory Commands ---

interface CommandOutcome {
  handled: boolean;
  reply?: string;
  toolsUsed?: string[];
  memoriesLearned?: string[];
  memoriesForgotten?: number;
  retrained?: boolean;
}

function tryHandleTeachingOrMemoryCommand(raw: string): CommandOutcome {
  const trimmed = raw.trim();

  // Pattern A: "cuando te diga X responde Y" / "si te pregunto X contesta Y"
  const teachPairPatterns = [
    /^(?:atlas[,:\s]+)?(?:cuando|si)\s+(?:te\s+)?(?:diga|pregunte|escriba|digan|pregunten)\s+[""«]?(.+?)[""»]?\s*(?:,|=>|->|:)?\s*(?:responde(?:me)?|contesta(?:me)?|di(?:me)?)\s+[""«]?(.+?)[""»]?$/i,
    /^(?:atlas[,:\s]+)?aprende\s+que\s+(?:a|cuando)?\s*[""«]?(.+?)[""»]?\s+(?:se\s+responde|respondes)\s+[""«]?(.+?)[""»]?$/i,
    /^(?:atlas[,:\s]+)?entrena(?:te)?[:\s]+[""«]?(.+?)[""»]?\s*(?:=>|->|\|)\s*[""«]?(.+?)[""»]?$/i,
  ];

  for (const pat of teachPairPatterns) {
    const m = pat.exec(trimmed);
    if (m && m[1]?.trim() && m[2]?.trim()) {
      const q = m[1].trim();
      const a = m[2].trim();
      addQaKnowledge(q, a, 'entrenado');

      const slug = normalizeText(q)
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);
      const tag = `usuario_${slug || Date.now()}`;
      upsertTrainingIntent({
        tag,
        description: `Entrenado en chat: ${q.slice(0, 50)}`,
        utterances: [q],
        responses: [a],
        source: 'user',
      });
      const stats = trainAtlasNetwork(160, 0.14);

      return {
        handled: true,
        reply: `¡Anotado! A partir de ahora cuando me digas **"${q}"**, responderé:\n\n> ${a}\n\nYa actualicé mi red neuronal con este ejemplo (${stats.exampleCount} ejemplos en total).`,
        toolsUsed: ['Entrenamiento MLP'],
        retrained: true,
      };
    }
  }

  // Pattern B: Explicit remember command
  const rememberMatch =
    /^(?:atlas[,:\s]+)?(?:por\s+favor\s+)?(?:recuerda|aprende|guarda|anota|memoriza)\s+(?:que\s+)?(.+)$/i.exec(
      trimmed
    );
  if (rememberMatch && rememberMatch[1]?.trim().length >= 3) {
    const fact = rememberMatch[1].trim();
    const saved = addMemory(fact, 'hecho');
    return {
      handled: true,
      reply: `Hecho, lo he guardado en mi memoria: **${saved.content}**.`,
      toolsUsed: ['Memoria SQLite'],
      memoriesLearned: [saved.content],
    };
  }

  // Pattern C: Personal introductions
  const nameMatch = /^(?:hola\s+(?:atlas[,:\s]+)?)?(?:me\s+llamo|mi\s+nombre\s+es)\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ\s]{2,40})$/i.exec(
    trimmed
  );
  if (nameMatch && nameMatch[1]) {
    const name = nameMatch[1].trim();
    const saved = addMemory(`El usuario se llama ${name}`, 'hecho');
    return {
      handled: true,
      reply: `¡Encantado, **${name}**! Me quedo con tu nombre para nuestras conversaciones. ¿Cómo llevas el día?`,
      toolsUsed: ['Memoria SQLite'],
      memoriesLearned: [saved.content],
    };
  }

  const personalFactMatch =
    /^(?:hola\s+(?:atlas[,:\s]+)?)?(?:me\s+gusta|prefiero|trabajo\s+en|vivo\s+en|estudio)\s+(.+)$/i.exec(
      trimmed
    );
  if (personalFactMatch && trimmed.length <= 140 && !trimmed.endsWith('?')) {
    const saved = addMemory(trimmed, /prefiero|me gusta/i.test(trimmed) ? 'preferencia' : 'hecho');
    return {
      handled: true,
      reply: `¡Qué bien! Me lo guardo para recordarlo: **${saved.content}**.`,
      toolsUsed: ['Memoria SQLite'],
      memoriesLearned: [saved.content],
    };
  }

  // Pattern D: Forget command
  const forgetMatch =
    /^(?:atlas[,:\s]+)?(?:olvida|borra|elimina)\s+(?:el\s+recuerdo\s+(?:de\s+)?|lo\s+de\s+|que\s+)?(.+)$/i.exec(
      trimmed
    );
  if (forgetMatch && forgetMatch[1]?.trim().length >= 2) {
    const target = forgetMatch[1].trim();
    const hits = searchMemories(target, 3);
    let deleted = 0;
    const deletedTexts: string[] = [];
    for (const h of hits) {
      if ((h.similarity ?? 0) >= 0.35 && deleteMemory(h.id)) {
        deleted++;
        deletedTexts.push(h.content);
      }
    }
    if (deleted > 0) {
      return {
        handled: true,
        reply: `Listo, lo he borrado de mi memoria:\n${deletedTexts.map((t) => `- ~~${t}~~`).join('\n')}`,
        toolsUsed: ['Memoria SQLite'],
        memoriesForgotten: deleted,
      };
    }
    return {
      handled: true,
      reply: `No encontré nada guardado sobre "${target}". Puedes revisar todo en **Ajustes → Memoria**.`,
      toolsUsed: ['Memoria SQLite'],
    };
  }

  // Pattern E: Recall memories / taught knowledge
  const norm = normalizeText(trimmed);
  if (
    /^(que recuerdas|que sabes de mi|cuales son tus recuerdos|muestrame tu memoria|que te he ensenado|como me llamo|quien soy)/.test(
      norm
    )
  ) {
    const mems = listMemories(15);
    const qas = listQaKnowledge().slice(0, 6);
    if (mems.length === 0) {
      return {
        handled: true,
        reply: 'Todavía no tengo recuerdos personales tuyos. Si me dices tu nombre o *"recuerda que..."*, lo guardaré.',
        toolsUsed: ['Memoria SQLite'],
      };
    }
    const lines = ['Esto es lo que recuerdo sobre ti:'];
    for (const m of mems) lines.push(`- ${m.content}`);
    if (qas.length > 0 && /ensenado/.test(norm)) {
      lines.push('\nY algunos temas que me has enseñado:');
      for (const q of qas) lines.push(`- **${q.question}**`);
    }
    return {
      handled: true,
      reply: lines.join('\n'),
      toolsUsed: ['Memoria SQLite'],
    };
  }

  return { handled: false };
}

// --- 2. Compound & Single Math Resolver ---

function formatMathSolution(sol: NonNullable<ReturnType<typeof solveMathQuery>>): string {
  const lines: string[] = [`El resultado de **${sol.expression}** es **${sol.formattedSummary}**.`];
  if (sol.steps.length > 0) {
    lines.push('\n**Pasos:**');
    for (const step of sol.steps) {
      lines.push(`- \`${step}\``);
    }
  }
  return lines.join('\n');
}

function tryResolveMath(raw: string): { reply: string; toolsUsed: string[] } | null {
  const single = solveMathQuery(raw);
  if (single) {
    return {
      reply: formatMathSolution(single),
      toolsUsed: ['Motor matemático exacto'],
    };
  }

  const strippedPrefix = raw
    .trim()
    .replace(
      /^(?:atlas[,:\s]+)?(?:por\s+favor[,:\s]+)?(?:y\s+)?(?:dime\s+)?(?:calcula|resuelve|cu[aá]nto\s+es|cu[aá]nto\s+da|eval[uú]a)\s+/i,
      ''
    );
  if (strippedPrefix !== raw.trim()) {
    const afterPrefix = solveMathQuery(strippedPrefix);
    if (afterPrefix) {
      return {
        reply: formatMathSolution(afterPrefix),
        toolsUsed: ['Motor matemático exacto'],
      };
    }
  }

  const parts = strippedPrefix.split(/\s+(?:y\s+(?:tambi[eé]n\s+)?(?:la|el)?|;)\s+/i);
  if (parts.length > 1 && parts.length <= 4) {
    const solutions = parts.map((p) => solveMathQuery(p.trim()));
    if (solutions.every((s) => s !== null)) {
      const blocks = solutions.map((s) => formatMathSolution(s!));
      return {
        reply: blocks.join('\n\n'),
        toolsUsed: ['Motor matemático exacto'],
      };
    }
  }

  const fallback = trySolveNaturalLanguageMath(raw);
  if (fallback.matched) {
    if (fallback.error) {
      return {
        reply: `No pude calcular \`${fallback.expression}\`: ${fallback.error}`,
        toolsUsed: ['Motor matemático exacto'],
      };
    }
    return {
      reply: fallback.explanation || `El resultado es **${fallback.decimalResult}**.`,
      toolsUsed: ['Motor matemático exacto'],
    };
  }

  return null;
}

// --- 3. Live Date & Time Resolver ---

function tryResolveDateTime(raw: string, clientTimezone?: string): { reply: string; toolsUsed: string[] } | null {
  const norm = normalizeText(raw);

  if (/\bcuantos\s+(dias|meses|horas|minutos|segundos)\s+tiene\b/.test(norm)) {
    return null;
  }

  const asksHour =
    /\b(que hora es|que horas son|dime la hora|hora actual|tienes la hora|cual es la hora|y la hora)\b/.test(norm);
  const asksDay =
    /\b(que dia es|que fecha es|fecha de hoy|dia de la semana|que numero de dia|hoy es|ayer fue|manana sera|que dia fue ayer|que dia es manana|que dia estamos)\b/.test(
      norm
    );
  const asksMonth = /\b(en que mes estamos|que mes es|mes actual|cual es el mes)\b/.test(norm);
  const asksYear = /\b(en que ano estamos|que ano es|ano actual|cual es el ano)\b/.test(norm);

  if (!asksHour && !asksDay && !asksMonth && !asksYear) {
    return null;
  }

  let dayOffset = 0;
  let dayLabel = 'Hoy';
  if (/\bayer\b/.test(norm) && !/\bhoy\b/.test(norm)) {
    dayOffset = -1;
    dayLabel = 'Ayer';
  } else if (/\bmanana\b/.test(norm) && !/\bhoy\b/.test(norm)) {
    dayOffset = 1;
    dayLabel = 'Mañana';
  }

  const dt = getLocalizedDateTime(clientTimezone, dayOffset);
  const parts: string[] = [];

  if (asksHour && dayOffset === 0) {
    parts.push(`Son las **${dt.time24}** (${dt.time12})`);
  }
  if (asksDay) {
    parts.push(`${dayLabel} es **${dt.dayOfWeek} ${dt.dayOfMonth} de ${dt.monthName} de ${dt.year}**`);
  }
  if (asksMonth && !asksDay) {
    parts.push(`Estamos en **${dt.monthName}** (mes ${dt.monthNumber} de ${dt.year})`);
  }
  if (asksYear && !asksDay && !asksMonth) {
    parts.push(`Estamos en el año **${dt.year}**`);
  }

  return {
    reply: `${parts.join('. ')}.`,
    toolsUsed: ['Reloj y calendario local'],
  };
}

// --- 4. Contextual Follow-up & Atlas Natural Reasoning Engine ("a su manera") ---

function tryResolveCodeHelper(raw: string): { reply: string; toolsUsed: string[] } | null {
  const norm = normalizeText(raw);
  const asksCode = /\b(hazme|crea|escribe|genera|dame|ejemplo|como hacer|como crear|codigo|script|programa|pagina|web)\b/.test(
    norm
  );
  if (!asksCode) return null;

  if (/\bhtml\b/.test(norm)) {
    if (/\b(formulario|login|registro|contacto|input)\b/.test(norm)) {
      return {
        reply: `Aquí tienes un formulario completo en **HTML** para recoger datos:\n\n\`\`\`html\n<!DOCTYPE html>\n<html lang="es">\n  <head>\n    <meta charset="UTF-8" />\n    <title>Formulario</title>\n  </head>\n  <body>\n    <h1>Contacto</h1>\n    <form action="/enviar" method="post">\n      <label for="nombre">Nombre:</label>\n      <input id="nombre" name="nombre" type="text" placeholder="Tu nombre" required />\n      <br /><br />\n      <label for="correo">Correo:</label>\n      <input id="correo" name="correo" type="email" placeholder="tu@correo.com" required />\n      <br /><br />\n      <button type="submit">Enviar</button>\n    </form>\n  </body>\n</html>\n\`\`\``,
        toolsUsed: ['Asistente HTML'],
      };
    }
    if (/\b(tabla|table|filas|columnas)\b/.test(norm)) {
      return {
        reply: `Aquí tienes una tabla en **HTML** bien estructurada:\n\n\`\`\`html\n<table>\n  <thead>\n    <tr>\n      <th>Lenguaje</th>\n      <th>Uso principal</th>\n    </tr>\n  </thead>\n  <tbody>\n    <tr>\n      <td>HTML</td>\n      <td>Estructura de páginas web</td>\n    </tr>\n    <tr>\n      <td>Lua</td>\n      <td>Videojuegos y scripting</td>\n    </tr>\n  </tbody>\n</table>\n\`\`\``,
        toolsUsed: ['Asistente HTML'],
      };
    }
    if (/\b(boton|button)\b/.test(norm)) {
      return {
        reply: `Así de fácil creas un botón en **HTML**:\n\n\`\`\`html\n<button type="button" onclick="alert('¡Hola desde HTML!')">\n  Haz clic aquí\n</button>\n\`\`\``,
        toolsUsed: ['Asistente HTML'],
      };
    }
    if (/\b(lista|ul|ol)\b/.test(norm)) {
      return {
        reply: `En **HTML** puedes hacer listas con viñetas (\`<ul>\`) o numeradas (\`<ol>\`):\n\n\`\`\`html\n<ul>\n  <li>Aprender HTML</li>\n  <li>Aprender Lua</li>\n</ul>\n\n<ol>\n  <li>Abrir editor</li>\n  <li>Guardar como index.html</li>\n</ol>\n\`\`\``,
        toolsUsed: ['Asistente HTML'],
      };
    }
    if (/\b(imagen|foto|img|enlace|link)\b/.test(norm)) {
      return {
        reply: `Así insertas enlaces e imágenes en **HTML**:\n\n\`\`\`html\n<a href="https://ejemplo.com" target="_blank" rel="noopener noreferrer">\n  Visitar página\n</a>\n\n<img src="foto.jpg" alt="Descripción de la foto" width="320" />\n\`\`\``,
        toolsUsed: ['Asistente HTML'],
      };
    }
    if (/\b(pagina|web|plantilla|estructura|completa|basica|hola mundo|primer)\b/.test(norm)) {
      return {
        reply: `Aquí tienes una página web completa en **HTML5** lista para guardar como \`index.html\` y abrir en tu navegador:\n\n\`\`\`html\n<!DOCTYPE html>\n<html lang="es">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>Mi primera página HTML</title>\n  </head>\n  <body>\n    <header>\n      <h1>Bienvenido a mi web</h1>\n    </header>\n    <main>\n      <p>Esta página está hecha con HTML puro.</p>\n      <button type="button" onclick="alert('¡Funciona!')">Probar botón</button>\n    </main>\n    <footer>\n      <p>Creado con Atlas</p>\n    </footer>\n  </body>\n</html>\n\`\`\``,
        toolsUsed: ['Asistente HTML'],
      };
    }
  }

  if (/\blua\b/.test(norm)) {
    if (/\b(roblox|touched|parte|jugador|player)\b/.test(norm)) {
      return {
        reply: `Ejemplo de script en **Lua para Roblox** (detectar cuando un jugador toca una pieza):\n\n\`\`\`lua\nlocal pieza = script.Parent\n\npieza.Touched:Connect(function(otroObjeto)\n  local humanoide = otroObjeto.Parent:FindFirstChild("Humanoid")\n  if humanoide then\n    print("¡Un jugador tocó la pieza!")\n    humanoide.WalkSpeed = 24\n  end\nend)\n\`\`\``,
        toolsUsed: ['Asistente Lua'],
      };
    }
    if (/\b(bucle|for|while|repeat|repetir|contador)\b/.test(norm)) {
      return {
        reply: `Aquí tienes un bucle \`for\` y un \`while\` en **Lua**:\n\n\`\`\`lua\nfor i = 1, 5 do\n  print("Número: " .. i)\nend\n\nlocal vidas = 3\nwhile vidas > 0 do\n  print("Te quedan " .. vidas .. " vidas")\n  vidas = vidas - 1\nend\n\`\`\``,
        toolsUsed: ['Asistente Lua'],
      };
    }
    if (/\b(tabla|lista|array|diccionario|inventario)\b/.test(norm)) {
      return {
        reply: `En **Lua** las tablas sirven tanto para listas (empiezan en 1) como para diccionarios:\n\n\`\`\`lua\nlocal inventario = { "espada", "escudo", "poción" }\nfor i, objeto in ipairs(inventario) do\n  print(i .. ": " .. objeto)\nend\n\nlocal heroe = {\n  nombre = "Atlas",\n  nivel = 5,\n  energia = 100\n}\nprint(heroe.nombre .. " tiene nivel " .. heroe.nivel)\n\`\`\``,
        toolsUsed: ['Asistente Lua'],
      };
    }
    if (/\b(funcion|sumar|calcular|saludar)\b/.test(norm)) {
      return {
        reply: `Así defines y llamas funciones en **Lua**:\n\n\`\`\`lua\nlocal function sumar(a, b)\n  return a + b\nend\n\nlocal function saludar(nombre)\n  return "¡Hola, " .. nombre .. "!"\nend\n\nprint(saludar("Atlas"))\nprint("Suma:", sumar(7, 5))\n\`\`\``,
        toolsUsed: ['Asistente Lua'],
      };
    }
    if (/\b(hola mundo|basico|primer|script|programa|empezar)\b/.test(norm)) {
      return {
        reply: `Tu primer script en **Lua** paso a paso:\n\n\`\`\`lua\nlocal nombre = "Atlas"\nlocal puntos = 10\n\nprint("¡Hola mundo desde Lua!")\nprint("Jugador: " .. nombre)\n\nif puntos >= 10 then\n  print("¡Nivel superado!")\nelse\n  print("Sigue intentando")\nend\n\`\`\``,
        toolsUsed: ['Asistente Lua'],
      };
    }
  }

  return null;
}

function tryResolveMathTeaching(words: string[]): { reply: string; toolsUsed: string[] } | null {
  const wantsTeach = hasFuzzyWord(words, ['ensename', 'ensenar', 'ensenarme', 'explica', 'explicame', 'explicar', 'como', 'aprender', 'practicar']);
  if (!wantsTeach) return null;

  if (hasFuzzyWord(words, ['sumar', 'suma', 'sumas'])) {
    return {
      reply:
        '**Sumar** es juntar dos o más cantidades para saber cuánto tienes en total.\n\nSi quieres hacerlo mentalmente o en papel sin equivocarte:\n1. Alinea los números por la derecha (unidades con unidades, decenas con decenas).\n2. Suma primero la columna de la derecha.\n3. Si pasa de 9, deja la última cifra y súmale el `1` que te llevas a la columna siguiente.\n\n**Ejemplo (`27 + 15`):**\n- Unidades: `7 + 5 = 12` (pones `2` y llevas `1`).\n- Decenas: `2 + 1 + 1 = 4`.\n- Total: **42**.\n\nPrueba ahora tú escribiéndome cualquier suma aquí (por ejemplo `38 + 47`) y la comprobamos juntos.',
      toolsUsed: ['Guía de matemáticas'],
    };
  }

  if (hasFuzzyWord(words, ['restar', 'resta', 'restas'])) {
    return {
      reply:
        '**Restar** es quitar una cantidad a otra o calcular cuánto falta para llegar de un número a otro.\n\n**Ejemplo (`53 - 18`):**\n1. Alinea unidades con unidades. Como a `3` no le puedes quitar `8`, pide `1` decena prestada al `5` (el `5` queda en `4` y el `3` se vuelve `13`).\n2. Unidades: `13 - 8 = 5`.\n3. Decenas: `4 - 1 = 3`.\n- Resultado: **35**.\n\nSi quieres, ponme una resta para practicar.',
      toolsUsed: ['Guía de matemáticas'],
    };
  }

  if (hasFuzzyWord(words, ['multiplicar', 'multiplicacion', 'multiplicaciones'])) {
    return {
      reply:
        '**Multiplicar** es simplemente una suma rápida repetida varias veces: `4 × 3` significa sumar `4` tres veces (`4 + 4 + 4 = 12`).\n\n**Truco práctico (`14 × 3`):**\n- Separa en partes fáciles: `(10 × 3) + (4 × 3)`\n- `30 + 12 = 42`.\n\nDime cualquier multiplicación y te muestro los pasos.',
      toolsUsed: ['Guía de matemáticas'],
    };
  }

  if (hasFuzzyWord(words, ['dividir', 'division', 'divisiones'])) {
    return {
      reply:
        '**Dividir** es repartir una cantidad en partes iguales.\n\n**Ejemplo (`24 ÷ 6`):**\nPregúntate: *¿qué número multiplicado por `6` da `24`?*\nComo `6 × 4 = 24`, el resultado es **4**.\n\nSi la división no es exacta (por ejemplo `10 ÷ 4`), da `2.5` o `5/2` en fracción.',
      toolsUsed: ['Guía de matemáticas'],
    };
  }

  if (hasFuzzyWord(words, ['fraccion', 'fracciones'])) {
    return {
      reply:
        'Una **fracción** (`a/b`) representa partes de algo dividido en trozos iguales. Piensa en una pizza:\n- El número de abajo (**denominador**) dice en cuántas porciones se cortó la pizza.\n- El número de arriba (**numerador**) dice cuántas porciones tienes.\n\nPara sumar fracciones con distinto denominador (como `1/2 + 1/4`), las pasas al mismo denominador: `1/2` es igual a `2/4`, así que `2/4 + 1/4 = 3/4`.',
      toolsUsed: ['Guía de matemáticas'],
    };
  }

  if (hasFuzzyWord(words, ['raiz', 'raices', 'cuadrada'])) {
    return {
      reply:
        'La **raíz cuadrada** (`√`) hace justo lo contrario a elevar al cuadrado: busca qué número multiplicado por sí mismo da el valor original.\n\n- `√9 = 3` porque `3 × 3 = 9`.\n- `√144 = 12` porque `12 × 12 = 144`.\n\nPrueba pedirme `raíz cuadrada de 81` o cualquier otro número.',
      toolsUsed: ['Guía de matemáticas'],
    };
  }

  return null;
}

function tryResolveAtlasReasoning(
  raw: string,
  historyBefore: Array<{ role: 'user' | 'assistant'; content: string; toolsUsed?: string[] }>
): { reply: string; toolsUsed: string[] } | null {
  const words = tokenizeWords(raw);
  const norm = normalizeText(raw);
  const userName = getRememberedUserName();
  const recentText = historyBefore
    .slice(-4)
    .map((m) => normalizeText(m.content))
    .join(' ');

  // 1. Contextual "explain better / deeper" follow-ups (handles typos like "explacas")
  const asksDeeper =
    hasFuzzyWord(words, ['explica', 'explicame', 'explicar', 'explicarlo', 'mejor', 'entiendo', 'entendi', 'facil', 'pasos', 'detalle']) &&
    (/\b(mejor|mas facil|no entendi|no entiendo|paso a paso|desde cero|despacio|otra forma)\b/.test(norm) ||
      hasFuzzyWord(words, ['explacas', 'esplicas', 'explicalo']));

  if (asksDeeper) {
    const contextScope = `${norm} ${recentText}`;
    if (hasFuzzyWord(words, ['programar', 'programacion', 'codigo']) || /\b(programar|programacion|html|lua)\b/.test(contextScope)) {
      if (/\bhtml\b/.test(norm) && !/\blua\b/.test(norm)) {
        return {
          reply:
            'Te lo explico aún más fácil: imagina que **HTML** son las etiquetas de cajas donde guardas cada cosa de una página web.\n\nCada etiqueta abre con `<etiqueta>` y cierra con `</etiqueta>`:\n- `<h1>Título grande</h1>` → es el título principal.\n- `<p>Texto normal</p>` → es un párrafo.\n- `<button>Pulsar</button>` → crea un botón en pantalla.\n\nSi guardas eso en un archivo llamado `web.html` y lo abres con doble clic en tu navegador, ¡ya tienes tu primera página funcionando!',
          toolsUsed: ['Razonamiento contextual'],
        };
      }
      if (/\blua\b/.test(norm) && !/\bhtml\b/.test(norm)) {
        return {
          reply:
            'Vamos paso a paso con **Lua**, súper sencillo:\n\n1. **Guardar un dato (variable):**\n   `local vidas = 3` → creas una caja llamada `vidas` con el número `3`.\n2. **Tomar una decisión (`if`):**\n   ```lua\n   if vidas > 0 then\n     print("Sigues jugando")\n   else\n     print("Game Over")\n   end\n   ```\n3. **Repetir algo (`for`):**\n   ```lua\n   for i = 1, 3 do\n     print("Salto " .. i)\n   end\n   ```\n\nCon solo esos tres bloques ya puedes empezar a programar lógica real en Lua o Roblox.',
          toolsUsed: ['Razonamiento contextual'],
        };
      }
      const greeting = userName ? `Mira, ${userName}, te` : 'Te';
      return {
        reply: `${greeting} lo explico de una forma mucho más visual y paso a paso:\n\nProgramar es como darle una **receta de cocina** a alguien que sigue las órdenes al pie de la letra. No puedes decirle *"haz algo rico"*; tienes que darle pasos exactos.\n\n**Tu ruta sencilla para empezar hoy mismo:**\n\n1. **Primero HTML (lo que se ve):**\n   Sirve para poner títulos, textos y botones en pantalla usando etiquetas:\n   \`\`\`html\n   <h1>Hola</h1>\n   <button>Empezar</button>\n   \`\`\`\n\n2. **Luego Lua (lo que piensa y decide):**\n   Sirve para guardar datos y tomar decisiones:\n   \`\`\`lua\n   local puntos = 10\n   if puntos >= 10 then\n     print("¡Ganaste!")\n   end\n   \`\`\`\n\n¿Cuál quieres probar primero ahora: escribimos juntos una mini página en **HTML** o un mini juego de preguntas en **Lua**?`,
        toolsUsed: ['Razonamiento contextual'],
      };
    }
  }

  // 2. Explicit HTML capability / intro / question (guards against math hijacking!)
  if (hasFuzzyWord(words, ['html'])) {
    if (hasFuzzyWord(words, ['sabes', 'conoces', 'entiendes', 'puedes', 'dominas'])) {
      const variants = [
        '¡Sí, claro que sé **HTML**! Es la base de todas las páginas web: usas etiquetas como `<h1>` para títulos, `<p>` para párrafos, `<a>` para enlaces o `<button>` para botones. Si quieres, pídeme una plantilla básica o pregúntame cómo hacer un formulario o una tabla.',
        '¡Por supuesto! Conozco **HTML** muy bien. Puedes pedirme desde la estructura básica de una web hasta botones, listas, imágenes o formularios, y lo vamos viendo paso a paso.',
      ];
      return {
        reply: variants[historyBefore.length % variants.length],
        toolsUsed: ['Conocimiento HTML'],
      };
    }
  }

  // 3. Explicit Lua capability / intro / question
  if (hasFuzzyWord(words, ['lua'])) {
    if (hasFuzzyWord(words, ['sabes', 'conoces', 'entiendes', 'puedes', 'dominas'])) {
      const variants = [
        '¡Sí! Sé **Lua** y me encanta porque es súper claro para empezar a programar lógica real: variables con `local`, decisiones con `if ... then ... end`, bucles `for`, funciones y tablas `{}`. ¿Quieres ver un ejemplo desde cero o algo para Roblox?',
        '¡Claro que sí! Trabajo muy bien con **Lua**. Puedo explicarte sus variables, tablas (listas desde índice 1), funciones, bucles o ayudarte a escribir scripts.',
      ];
      return {
        reply: variants[historyBefore.length % variants.length],
        toolsUsed: ['Conocimiento Lua'],
      };
    }
  }

  // 4. Math teaching (sumar, restar, multiplicar, dividir, fracciones, raíz)
  const mathTeach = tryResolveMathTeaching(words);
  if (mathTeach) return mathTeach;

  // 5. General programming teaching ("me enseñas a programar", "quiero aprender a programar")
  if (
    hasFuzzyWord(words, ['programar', 'programacion']) &&
    hasFuzzyWord(words, ['ensenas', 'ensename', 'ensenar', 'aprender', 'empiezo', 'empezar', 'explicas', 'explicame'])
  ) {
    return {
      reply:
        '¡Claro que te enseño! Lo mejor es no complicarse al inicio e ir en dos piezas muy claras:\n\n1. **HTML** (primer lenguaje visual): aprendes a poner títulos, párrafos, enlaces y botones en una página web.\n2. **Lua** (primer lenguaje de lógica): aprendes a guardar datos (`local puntos = 0`), hacer condiciones (`if ... then ... end`), repetir acciones (`for`) y crear funciones.\n\nSi te parece bien, dime si prefieres arrancar ahora con **tu primera página en HTML** o con **tu primer script en Lua**.',
      toolsUsed: ['Guía de programación'],
    };
  }

  return null;
}

function tryResolveFollowUp(
  cleanContent: string,
  historyBefore: Array<{ role: 'user' | 'assistant'; content: string; toolsUsed?: string[] }>
): { reply: string; toolsUsed: string[] } | null {
  const norm = normalizeText(cleanContent);
  const isRepeatRequest = /^(otro|otra|dame otro|cuentame otro|uno mas|otra mas|dime otro|mas)$/.test(norm);
  if (!isRepeatRequest || historyBefore.length === 0) return null;

  const lastAssistant = [...historyBefore].reverse().find((m) => m.role === 'assistant');
  if (!lastAssistant) return null;

  const toolStr = (lastAssistant.toolsUsed || []).join(' ');
  const tagMatch = /MLP \(([^·\s]+)/.exec(toolStr);
  if (!tagMatch) return null;

  const intent = listTrainingIntents().find((i) => i.tag === tagMatch[1]);
  if (!intent || intent.responses.length <= 1) return null;

  const alternatives = intent.responses.filter((r) => r !== lastAssistant.content);
  const chosen = alternatives[Math.floor(Math.random() * alternatives.length)] || intent.responses[0];
  return {
    reply: chosen,
    toolsUsed: [`Red neuronal MLP (${intent.tag})`],
  };
}

// --- 5. Main Local Cognitive Streaming Pipeline ---

export async function streamThreadReply(
  thread: ThreadRecord,
  userContent: string,
  imageDataUrl: string | null,
  clientTimezone: string | undefined,
  callbacks: StreamCallbacks
): Promise<void> {
  ensureSeededAndTrained();

  const cleanContent = userContent.trim();
  const historyBefore = listMessages(thread.id, 30);

  const relevantMemories = searchMemories(cleanContent, 5);
  const memoriesUsed = relevantMemories.map((m) => m.content);

  const userMsg = addMessage({
    threadId: thread.id,
    role: 'user',
    content: cleanContent,
    imageDataUrl,
    memoriesUsed,
  });

  callbacks.onMeta({ memoriesUsed, userMessageId: userMsg.id });

  let reply = '';
  let toolsUsed: string[] = [];
  let memoriesLearned: string[] = [];
  let memoriesForgotten = 0;
  let retrained = false;

  // Step A: Teaching & memory commands
  const cmd = tryHandleTeachingOrMemoryCommand(cleanContent);
  if (cmd.handled && cmd.reply) {
    callbacks.onTool({ name: 'memory_train', label: 'Actualizando memoria y entrenamiento...' });
    reply = cmd.reply;
    toolsUsed = cmd.toolsUsed || [];
    memoriesLearned = cmd.memoriesLearned || [];
    memoriesForgotten = cmd.memoriesForgotten || 0;
    retrained = Boolean(cmd.retrained);
  }

  // Step B: Deterministic math & fractions & equations
  if (!reply) {
    const mathRes = tryResolveMath(cleanContent);
    if (mathRes) {
      callbacks.onTool({ name: 'math', label: 'Calculando...' });
      reply = mathRes.reply;
      toolsUsed = mathRes.toolsUsed;
    }
  }

  // Step C: Live local clock & calendar
  if (!reply) {
    const dtRes = tryResolveDateTime(cleanContent, clientTimezone);
    if (dtRes) {
      callbacks.onTool({ name: 'clock', label: 'Consultando reloj...' });
      reply = dtRes.reply;
      toolsUsed = dtRes.toolsUsed;
    }
  }

  // Step D: Follow-up continuation ("dame otro", "uno más")
  if (!reply) {
    const followRes = tryResolveFollowUp(cleanContent, historyBefore);
    if (followRes) {
      reply = followRes.reply;
      toolsUsed = followRes.toolsUsed;
    }
  }

  // Step E: Image attachment notice
  if (!reply && imageDataUrl) {
    reply =
      'He guardado tu imagen en la conversación. Como estoy funcionando 100 % en local sin servidores externos, aún no puedo analizar fotos automáticamente; si me cuentas qué es, lo recordaré para más adelante.';
    toolsUsed = ['Registro local'];
  }

  // Step E.5: HTML & Lua code assistant
  if (!reply) {
    const codeRes = tryResolveCodeHelper(cleanContent);
    if (codeRes) {
      reply = codeRes.reply;
      toolsUsed = codeRes.toolsUsed;
    }
  }

  // Step E.8: Atlas natural reasoning, typo-tolerant teaching & contextual deepening
  if (!reply) {
    const reasoningRes = tryResolveAtlasReasoning(cleanContent, historyBefore);
    if (reasoningRes) {
      reply = reasoningRes.reply;
      toolsUsed = reasoningRes.toolsUsed;
    }
  }

  // Step F: Semantic Q&A knowledge base
  if (!reply) {
    const qaHits = searchQaKnowledge(cleanContent, 3);
    const queryWords = tokenizeWords(cleanContent);
    const minQaSim = queryWords.length <= 1 ? 0.85 : 0.56;
    if (qaHits.length > 0 && (qaHits[0].similarity ?? 0) >= minQaSim) {
      reply = qaHits[0].answer;
      toolsUsed = [`Conocimiento (${qaHits[0].topic})`];
    }
  }

  // Step G: Memory recall when user asks about a stored fact
  if (!reply && relevantMemories.length > 0 && (relevantMemories[0].similarity ?? 0) >= 0.45) {
    const isQuestion = /\?|\b(que|cual|quien|donde|como|cuando|cuanto)\b/i.test(normalizeText(cleanContent));
    if (isQuestion) {
      reply = `Según lo que recuerdo: **${relevantMemories[0].content}**.`;
      toolsUsed = ['Memoria SQLite'];
    }
  }

  // Step H: Local MLP Neural Network classification (with topic guard)
  if (!reply) {
    const prediction = classifyIntent(cleanContent);
    const intents = listTrainingIntents();
    const normWords = tokenizeWords(cleanContent);
    const mentionsProgrammingTopic = hasFuzzyWord(normWords, ['html', 'lua', 'programar', 'programacion']);
    const chosenCandidate =
      prediction?.topCandidates.find(
        (c) => !(mentionsProgrammingTopic && (c.tag === 'matematicas_ayuda' || c.tag === 'matematicas_ensenanza'))
      ) || prediction;

    const matchedIntent = chosenCandidate ? intents.find((i) => i.tag === chosenCandidate.tag) : undefined;

    if (chosenCandidate && chosenCandidate.confidence >= 0.36 && matchedIntent && matchedIntent.responses.length > 0) {
      const idx = historyBefore.length % matchedIntent.responses.length;
      reply = matchedIntent.responses[idx];
      toolsUsed = [`Red neuronal MLP (${chosenCandidate.tag} · ${Math.round(chosenCandidate.confidence * 100)}%)`];
    } else {
      reply = `Aún no me sé bien ese tema ("${cleanContent}"), así que prefiero serte sincera y no inventarlo.\n\nSi quieres, explícame qué debería responder pulsando el icono de entrenar abajo o dime: *"cuando te diga ${cleanContent} responde ..."* y lo aprendo al instante.`;
      toolsUsed = ['Aprendizaje pendiente'];
    }
  }

  await emitChunkedText(reply, callbacks.onChunk);

  const assistantMsg = addMessage({
    threadId: thread.id,
    role: 'assistant',
    content: reply,
    groundingSources: [],
    memoriesUsed,
    toolsUsed,
  });

  let updatedTitle: string | undefined;
  if (historyBefore.length === 0 && thread.title === 'Nueva conversación') {
    const candidateTitle = buildThreadTitle(cleanContent);
    if (candidateTitle.length > 1) {
      updateThread(thread.id, { title: candidateTitle });
      updatedTitle = candidateTitle;
    }
  }

  callbacks.onDone({
    assistantMessageId: assistantMsg.id,
    groundingSources: [],
    memoriesLearned,
    memoriesForgotten,
    toolsUsed,
    updatedTitle,
    retrained,
  });
}
