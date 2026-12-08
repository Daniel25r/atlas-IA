// --- 1. Safe Recursive-Descent Math & Fraction Evaluator (Zero eval, Zero API) ---

interface Token {
  type: 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'bang';
  value: string;
}

function tokenizeMath(expr: string): Token[] {
  const normalized = expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\*\*/g, '^')
    .replace(/√/g, 'sqrt')
    .replace(/π/g, 'pi');

  const tokens: Token[] = [];
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      let dotCount = 0;
      while (i < normalized.length && /[0-9.]/.test(normalized[i])) {
        if (normalized[i] === '.') dotCount++;
        if (dotCount > 1) throw new Error(`Número inválido cerca de "${num}"`);
        num += normalized[i++];
      }
      tokens.push({ type: 'number', value: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < normalized.length && /[a-zA-Z0-9_]/.test(normalized[i])) {
        ident += normalized[i++];
      }
      tokens.push({ type: 'ident', value: ident.toLowerCase() });
      continue;
    }
    if ('+-*/^%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch });
      i++;
      continue;
    }
    if (ch === '!') {
      tokens.push({ type: 'bang', value: ch });
      i++;
      continue;
    }
    throw new Error(`Carácter no reconocido: "${ch}"`);
  }

  return tokens;
}

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error('El factorial solo acepta enteros entre 0 y 170.');
  }
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

function evaluateAst(tokens: Token[]): number {
  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (
      peek()?.type === 'op' &&
      (peek()!.value === '*' || peek()!.value === '/' || peek()!.value === '%')
    ) {
      const op = consume().value;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('No se puede dividir entre cero.');
        left /= right;
      } else {
        if (right === 0) throw new Error('Módulo entre cero no está definido.');
        left %= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek()?.type === 'op' && peek()!.value === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePostfix();
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (peek()?.type === 'bang') {
      consume();
      val = factorial(val);
    }
    return val;
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error('Expresión incompleta.');

    if (tok.type === 'number') {
      consume();
      const n = Number(tok.value);
      if (Number.isNaN(n)) throw new Error(`Número inválido: ${tok.value}`);
      return n;
    }

    if (tok.type === 'ident') {
      consume();
      const name = tok.value;
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;

      if (peek()?.type === 'lparen') {
        consume();
        const args: number[] = [];
        if (peek()?.type !== 'rparen') {
          args.push(parseExpression());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseExpression());
          }
        }
        if (peek()?.type !== 'rparen') {
          throw new Error(`Falta paréntesis de cierre en ${name}().`);
        }
        consume();

        switch (name) {
          case 'sqrt':
          case 'raiz':
            if (args[0] < 0) throw new Error('No existe raíz cuadrada real de un número negativo.');
            return Math.sqrt(args[0]);
          case 'cbrt':
            return Math.cbrt(args[0]);
          case 'abs':
            return Math.abs(args[0]);
          case 'round':
            return Math.round(args[0]);
          case 'floor':
            return Math.floor(args[0]);
          case 'ceil':
            return Math.ceil(args[0]);
          case 'log':
          case 'log10':
            if (args[0] <= 0) throw new Error('El logaritmo requiere un argumento positivo.');
            return Math.log10(args[0]);
          case 'ln':
            if (args[0] <= 0) throw new Error('El logaritmo natural requiere un argumento positivo.');
            return Math.log(args[0]);
          case 'sin':
          case 'sen':
            return Math.sin(args[0]);
          case 'cos':
            return Math.cos(args[0]);
          case 'tan':
            return Math.tan(args[0]);
          case 'pow':
            return Math.pow(args[0], args[1] ?? 2);
          case 'nthroot':
            return Math.pow(args[0], 1 / (args[1] ?? 2));
          default:
            throw new Error(`Función matemática desconocida: ${name}`);
        }
      }
      throw new Error(`Símbolo desconocido: ${name}`);
    }

    if (tok.type === 'lparen') {
      consume();
      const val = parseExpression();
      if (peek()?.type !== 'rparen') {
        throw new Error('Falta paréntesis de cierre ")".');
      }
      consume();
      return val;
    }

    throw new Error(`Token inesperado: "${tok.value}"`);
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error(`Símbolo inesperado cerca de "${tokens[pos].value}"`);
  }
  return result;
}

function approximateFraction(value: number): string | null {
  if (!Number.isFinite(value) || Number.isInteger(value)) return null;
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  let bestNum = 1;
  let bestDen = 1;
  let bestErr = Math.abs(abs - 1);

  for (let den = 1; den <= 10000; den++) {
    const num = Math.round(abs * den);
    const err = Math.abs(abs - num / den);
    if (err < bestErr) {
      bestErr = err;
      bestNum = num;
      bestDen = den;
    }
    if (err < 1e-11) break;
  }

  if (bestErr < 1e-9 && bestDen > 1) {
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    const d = gcd(bestNum, bestDen);
    return `${sign < 0 ? '-' : ''}${bestNum / d}/${bestDen / d}`;
  }
  return null;
}

export function evaluateMathExpression(expression: string): {
  ok: boolean;
  expression: string;
  decimalResult?: number;
  fractionResult?: string | null;
  error?: string;
} {
  try {
    const tokens = tokenizeMath(expression);
    if (tokens.length === 0) return { ok: false, expression, error: 'Expresión vacía.' };
    const val = evaluateAst(tokens);
    const cleanVal = Number(val.toPrecision(14));
    return {
      ok: true,
      expression,
      decimalResult: cleanVal,
      fractionResult: approximateFraction(cleanVal),
    };
  } catch (err) {
    return {
      ok: false,
      expression,
      error: err instanceof Error ? err.message : 'No se pudo evaluar.',
    };
  }
}

// Natural-language Spanish/English math extractor (handles "1+1", "suma 5 y 3", "raíz cuadrada de 144", "3/4 + 5/6", etc.)
export function trySolveNaturalLanguageMath(input: string): {
  matched: boolean;
  expression: string;
  decimalResult?: number;
  fractionResult?: string | null;
  error?: string;
  explanation?: string;
} {
  let s = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!]/g, ' ')
    .replace(/,/g, '.')
    .trim();

  // Strip common conversational prefixes
  s = s
    .replace(
      /^(hola\s+atlas\s+|atlas\s+)?(por favor\s+)?(dime\s+)?(cuanto\s+es|cuanto\s+da|calcula|resuelve|opera|haz|cual\s+es\s+el\s+resultado\s+de|cual\s+es\s+la|cual\s+es\s+el|que\s+es)\s+/g,
      ''
    )
    .trim();

  // Handle percentage: "20% de 150" or "el 15 por ciento de 200"
  s = s.replace(/\b(?:el\s+)?(\d+(?:\.\d+)?)\s*(?:%|por\s+ciento)\s+de\s+(\d+(?:\.\d+)?)/g, '($1/100)*$2');

  // Handle "la mitad de X", "el doble de X", "el triple de X"
  s = s.replace(/\b(?:la\s+)?mitad\s+de\s+(\d+(?:\.\d+)?)/g, '($1/2)');
  s = s.replace(/\b(?:el\s+)?doble\s+de\s+(\d+(?:\.\d+)?)/g, '($1*2)');
  s = s.replace(/\b(?:el\s+)?triple\s+de\s+(\d+(?:\.\d+)?)/g, '($1*3)');

  // Handle square/cube roots in Spanish: "raiz cuadrada de 144" -> "sqrt(144)"
  s = s.replace(/\braiz\s+cuadrada\s+de\s+(\([^)]+\)|\d+(?:\.\d+)?)/g, 'sqrt($1)');
  s = s.replace(/\braiz\s+cubica\s+de\s+(\([^)]+\)|\d+(?:\.\d+)?)/g, 'cbrt($1)');
  s = s.replace(/\braiz\s+de\s+(\([^)]+\)|\d+(?:\.\d+)?)/g, 'sqrt($1)');
  s = s.replace(/√\s*(\([^)]+\)|\d+(?:\.\d+)?)/g, 'sqrt($1)');

  // Handle powers: "5 al cuadrado", "2 al cubo", "3 elevado a 4"
  s = s.replace(/(\d+(?:\.\d+)?)\s+al\s+cuadrado/g, '($1^2)');
  s = s.replace(/(\d+(?:\.\d+)?)\s+al\s+cubo/g, '($1^3)');
  s = s.replace(/\belevado\s+a(?:\s+la)?\s+/g, '^');

  // Handle Spanish binary verbs: "suma 5 y 3", "resta 10 y 4", "multiplica 6 por 7", "divide 20 entre 4"
  s = s.replace(/\bsuma(?:r)?\s+(\d+(?:\.\d+)?)\s+(?:y|mas|con)\s+(\d+(?:\.\d+)?)/g, '($1+$2)');
  s = s.replace(/\bresta(?:r)?\s+(\d+(?:\.\d+)?)\s+(?:y|menos)\s+(\d+(?:\.\d+)?)/g, '($1-$2)');
  s = s.replace(/\bmultiplica(?:r)?\s+(\d+(?:\.\d+)?)\s+(?:por|y)\s+(\d+(?:\.\d+)?)/g, '($1*$2)');
  s = s.replace(/\bdivide(?:r)?\s+(\d+(?:\.\d+)?)\s+(?:entre|por|sobre)\s+(\d+(?:\.\d+)?)/g, '($1/$2)');

  // Handle word operators between numbers
  s = s
    .replace(/\bmas\b/g, '+')
    .replace(/\bmenos\b/g, '-')
    .replace(/\bpor\b/g, '*')
    .replace(/\bentre\b/g, '/')
    .replace(/\bdividido\s+entre\b/g, '/')
    .replace(/\bdividido\s+por\b/g, '/')
    .replace(/\bx\b/g, '*');

  // Remove remaining filler words like "y", "es", "igual a" if expression is otherwise math
  const candidate = s.replace(/\s+/g, ' ').trim();
  const hasMathOperatorOrFunc =
    /[+\-*/^%√]/.test(candidate) || /\b(sqrt|cbrt|sin|sen|cos|tan|log|ln|abs)\b/.test(candidate);
  const hasDigit = /\d/.test(candidate);

  if (!hasDigit || !hasMathOperatorOrFunc) {
    return { matched: false, expression: '' };
  }

  // Only accept if all remaining characters are valid math expression chars
  const cleanedExpr = candidate.replace(/=/g, '').trim();
  if (!/^[0-9a-zA-Z_+\-*/^%().\s!]+$/.test(cleanedExpr)) {
    return { matched: false, expression: '' };
  }

  const res = evaluateMathExpression(cleanedExpr);
  if (!res.ok) {
    return {
      matched: true,
      expression: cleanedExpr,
      error: res.error,
    };
  }

  const isFractionInput = /\d+\s*\/\s*\d+/.test(cleanedExpr);
  let explanation = `Resultado de **${cleanedExpr}**: **${res.decimalResult}**`;
  if (res.fractionResult && (isFractionInput || !Number.isInteger(res.decimalResult))) {
    explanation += `\n\n- Forma fraccionaria exacta: \`${res.fractionResult}\`\n- Forma decimal: \`${res.decimalResult}\``;
  }

  return {
    matched: true,
    expression: cleanedExpr,
    decimalResult: res.decimalResult,
    fractionResult: res.fractionResult,
    explanation,
  };
}

// --- 2. Live Date & Time Helper (Zero API) ---

export function getLocalizedDateTime(timezone?: string, dayOffset = 0): {
  iso: string;
  timezone: string;
  time24: string;
  time12: string;
  dayOfWeek: string;
  dayOfMonth: number;
  monthName: string;
  monthNumber: number;
  year: number;
  formattedFull: string;
} {
  const now = new Date(Date.now() + dayOffset * 86400000);
  let safeTz = 'UTC';
  if (timezone) {
    try {
      Intl.DateTimeFormat('es-ES', { timeZone: timezone }).format(now);
      safeTz = timezone;
    } catch {
      safeTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    }
  } else {
    safeTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  }

  const time24 = new Intl.DateTimeFormat('es-ES', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);

  const time12 = new Intl.DateTimeFormat('es-ES', {
    timeZone: safeTz,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);

  const dayOfWeek = new Intl.DateTimeFormat('es-ES', {
    timeZone: safeTz,
    weekday: 'long',
  }).format(now);

  const monthName = new Intl.DateTimeFormat('es-ES', {
    timeZone: safeTz,
    month: 'long',
  }).format(now);

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === 'year')?.value ?? now.getUTCFullYear());
  const monthNumber = Number(parts.find((p) => p.type === 'month')?.value ?? now.getUTCMonth() + 1);
  const dayOfMonth = Number(parts.find((p) => p.type === 'day')?.value ?? now.getUTCDate());

  const formattedFull = `${dayOfWeek}, ${dayOfMonth} de ${monthName} de ${year}, ${time24} (${safeTz})`;

  return {
    iso: now.toISOString(),
    timezone: safeTz,
    time24,
    time12,
    dayOfWeek,
    dayOfMonth,
    monthName,
    monthNumber,
    year,
    formattedFull,
  };
}
