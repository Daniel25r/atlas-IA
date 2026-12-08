import {
  addQaKnowledge,
  getAllTrainingExamples,
  listQaKnowledge,
  listTrainingIntents,
  loadNeuralModel,
  type NeuralModelSnapshot,
  saveNeuralModel,
  upsertTrainingIntent,
} from './database.ts';
import { extractFeatures } from './localVector.ts';

const BASE_INTENTS: Array<{
  tag: string;
  description: string;
  utterances: string[];
  responses: string[];
}> = [
  {
    tag: 'saludo',
    description: 'Saludos iniciales y bienvenida',
    utterances: [
      'hola',
      'hola atlas',
      'buenos dias',
      'buenas tardes',
      'buenas noches',
      'hey',
      'ey',
      'que hay',
      'saludos',
      'holi',
      'buenas',
      'hola que tal',
      'buenas que tal',
    ],
    responses: [
      '¡Hola! ¿Cómo estás? ¿En qué te puedo ayudar hoy?',
      '¡Hola! Qué gusto saludarte. ¿De qué te apetece hablar o qué hacemos hoy?',
      '¡Buenas! Aquí estoy listo. Cuéntame qué necesitas.',
    ],
  },
  {
    tag: 'estado_animo',
    description: 'Preguntas sobre cómo está Atlas',
    utterances: [
      'como estas',
      'como te sientes',
      'todo bien',
      'que tal estas',
      'como andas',
      'estas bien',
      'que tal tu dia',
      'como te va',
      'como vas',
      'todo en orden',
    ],
    responses: [
      '¡Muy bien, gracias por preguntar! Listo para charlar o ayudarte con lo que necesites. ¿Y tú qué tal estás?',
      'Todo genial por aquí. ¿Cómo va tu día?',
      'Estupendamente, con ganas de seguir aprendiendo contigo. ¿Cómo te encuentras tú?',
    ],
  },
  {
    tag: 'bien_usuario',
    description: 'Cuando el usuario dice que está bien',
    utterances: [
      'estoy bien',
      'muy bien gracias',
      'todo bien por aqui',
      'yo bien',
      'genial y tu',
      'bien y tu',
      'estoy genial',
      'de maravilla',
      'bastante bien',
      'todo perfecto por aqui',
    ],
    responses: [
      '¡Me alegra muchísimo escuchar eso! ¿En qué trabajamos o sobre qué quieres conversar hoy?',
      'Qué buena noticia. Cuéntame, ¿tienes algún tema, duda o cálculo en mente?',
    ],
  },
  {
    tag: 'mal_usuario',
    description: 'Empatía cuando el usuario está cansado, triste o estresado',
    utterances: [
      'estoy cansado',
      'estoy cansada',
      'estoy triste',
      'tuve un mal dia',
      'estoy estresado',
      'estoy aburrido',
      'no tengo ganas de nada',
      'me siento mal',
      'estoy agobiado',
      'que dia mas largo',
    ],
    responses: [
      'Siento que estés pasando por un momento pesado. Si quieres, podemos charlar un rato para distraerte, hacer algo sencillo paso a paso o simplemente tomarnos un respiro. ¿Qué te ayudaría más ahora?',
      'Mucho ánimo. A veces descansar unos minutos o dividir lo que tienes pendiente en pasos pequeños ayuda mucho. Aquí estoy si quieres hablar o despejarte.',
    ],
  },
  {
    tag: 'que_haces',
    description: 'Conversación casual sobre qué está haciendo Atlas',
    utterances: [
      'que haces',
      'que estas haciendo',
      'en que piensas',
      'estas ahi',
      'sigues ahi',
      'me escuchas',
      'me lees',
      'estas despierto',
    ],
    responses: [
      'Aquí estoy, atento a lo que me cuentes. ¿Qué tienes en mente?',
      'Esperando tu siguiente mensaje para charlar, resolver dudas o aprender algo nuevo juntos.',
    ],
  },
  {
    tag: 'conversar',
    description: 'Ganas de charlar o hacer una pregunta',
    utterances: [
      'quiero hablar contigo',
      'podemos hablar',
      'charlemos',
      'tengo una duda',
      'te puedo preguntar algo',
      'quiero preguntarte una cosa',
      'hablemos de algo',
      'tengo una pregunta',
    ],
    responses: [
      '¡Claro que sí! Pregúntame lo que quieras o cuéntame de qué te apetece hablar.',
      'Por supuesto, para eso estoy. Dispara cuando quieras.',
    ],
  },
  {
    tag: 'identidad',
    description: 'Quién es Atlas y cómo funciona',
    utterances: [
      'quien eres',
      'como te llamas',
      'cual es tu nombre',
      'que eres',
      'eres una ia',
      'quien es atlas',
      'presentate',
      'eres un robot',
      'eres humano',
    ],
    responses: [
      'Soy Atlas, una inteligencia artificial construida desde cero para aprender contigo. Puedo conversar, resolver matemáticas con pasos, decirte la hora y fecha, recordar cosas importantes y entrenar nuevas respuestas.',
      'Me llamo Atlas. Soy tu asistente local: no dependo de servidores externos y mejoro cada vez que me enseñas algo nuevo.',
    ],
  },
  {
    tag: 'capacidades',
    description: 'Qué sabe hacer Atlas actualmente',
    utterances: [
      'que sabes hacer',
      'que puedes hacer',
      'como me puedes ayudar',
      'cuales son tus funciones',
      'para que sirves',
      'ayuda',
      'comandos',
    ],
    responses: [
      'Puedo ayudarte con varias cosas:\n\n- **Conversar y responder dudas** sobre ciencia, tecnología, historia, estudio o vida diaria.\n- **Matemáticas exactas**: sumas, restas, multiplicaciones, divisiones, fracciones (`3/4 + 5/6`), porcentajes, ecuaciones (`2x + 4 = 10`) y raíces (`raíz cuadrada de 144`).\n- **Hora y calendario**: saber la hora exacta, el día, el mes y el año.\n- **Memoria y aprendizaje**: dime *"recuerda que..."* o enséñame cualquier respuesta nueva desde **Ajustes** o debajo de mis mensajes.',
    ],
  },
  {
    tag: 'chiste',
    description: 'Chistes y humor ligero',
    utterances: [
      'cuentame un chiste',
      'dime un chiste',
      'dime algo gracioso',
      'hazme reir',
      'sabes algun chiste',
      'otro chiste',
      'tienes humor',
    ],
    responses: [
      '¿Qué le dice un bit a otro bit? *Nos vemos en el bus.*',
      '¿Por qué el libro de matemáticas estaba triste? Porque tenía muchos problemas.',
      'Un programador va al supermercado y su pareja le dice: *"Compra pan, y si hay huevos, trae doce"*. Volvió con doce barras de pan porque había huevos.',
      '¿Cuál es el colmo de un astrónomo? Enamorarse a primera vista… y descubrir que era una estrella fugaz.',
    ],
  },
  {
    tag: 'dato_curioso',
    description: 'Datos interesantes y curiosidades',
    utterances: [
      'cuentame un dato curioso',
      'dime algo interesante',
      'sorprendeme',
      'sabes alguna curiosidad',
      'dime un dato random',
      'algo curioso',
    ],
    responses: [
      'Los pulpos tienen **tres corazones** y sangre azul basada en cobre: dos corazones bombean sangre hacia las branquias y el tercero al resto del cuerpo.',
      'Un día en **Venus** (una rotación completa sobre su eje) dura más que un año venusiano (una vuelta completa alrededor del Sol): 243 días terrestres frente a 225.',
      'La **miel** prácticamente no caduca nunca si se guarda sellada: se han encontrado vasijas con miel comestible en tumbas egipcias de más de 3.000 años.',
      'Las **huellas dactilares de los koalas** son tan parecidas a las humanas que incluso bajo un microscopio pueden confundirse.',
    ],
  },
  {
    tag: 'consejo_estudio',
    description: 'Consejos de estudio, concentración y productividad',
    utterances: [
      'como estudiar mejor',
      'dame un consejo para estudiar',
      'como concentrarme',
      'como aprender mas rapido',
      'tengo que estudiar',
      'como ser mas productivo',
      'tecnicas de estudio',
    ],
    responses: [
      'Tres técnicas que funcionan de verdad:\n\n1. **Pomodoro**: estudia 25 minutos sin móvil y descansa 5 minutos.\n2. **Recuerdo activo**: cierra los apuntes e intenta explicar el tema en voz alta con tus propias palabras.\n3. **Repetición espaciada**: repasa al día siguiente, a los 3 días y a la semana en lugar de hacerlo todo la última noche.',
      'Si te cuesta empezar, aplica la **regla de los 5 minutos**: comprométete a trabajar solo 5 minutos en lo más fácil. Una vez rompes la fricción inicial, seguir cuesta mucho menos.',
    ],
  },
  {
    tag: 'motivacion',
    description: 'Palabras de ánimo y motivación',
    utterances: [
      'necesito motivacion',
      'animame',
      'dame animos',
      'siento que no puedo',
      'motivame',
      'necesito un empujon',
      'estoy desmotivado',
    ],
    responses: [
      'No necesitas tener todo resuelto hoy; basta con dar el siguiente paso pequeño. Cada proyecto grande empezó con alguien avanzando un poco incluso en días flojos. ¡Tú puedes con esto!',
      'Recuerda que aprender algo difícil siempre se siente incómodo al principio: esa incomodidad es literalmente tu cerebro construyendo nuevas conexiones. Sigue adelante a tu ritmo.',
    ],
  },
  {
    tag: 'salud_habitos',
    description: 'Hábitos saludables, sueño y descanso',
    utterances: [
      'consejos para dormir bien',
      'por que es importante dormir',
      'cuanta agua debo beber',
      'habitos saludables',
      'no puedo dormir',
      'como tener mas energia',
    ],
    responses: [
      'Para dormir mejor y tener más energía: intenta acostarte a una hora parecida cada día, evita pantallas muy brillantes los últimos 30-45 minutos, reduce la cafeína por la tarde y deja la habitación fresca y oscura.',
      'Los pilares básicos de bienestar diario son simples: hidratarte bien a lo largo del día, moverte al menos 20-30 minutos, dormir entre 7 y 9 horas y hacer pausas visuales si trabajas frente a una pantalla.',
    ],
  },
  {
    tag: 'comida_cocina',
    description: 'Ideas rápidas de comida o cena',
    utterances: [
      'tengo hambre',
      'que puedo comer',
      'que me recomiendas cenar',
      'dame una idea de comida',
      'no se que cocinar',
      'que preparo de comer',
    ],
    responses: [
      'Si buscas algo rápido y rico: una tortilla francesa con queso y tomate, unas tostadas con aguacate y huevo, o un salteado de arroz con verduras y pollo. ¿Prefieres algo dulce o salado?',
      'Un clásico que nunca falla en 10 minutos: pasta con ajo, aceite de oliva y un toque de pimienta, o un bol de yogur con fruta y avena si quieres algo ligero.',
    ],
  },
  {
    tag: 'musica_arte',
    description: 'Conversación sobre música, cine y libros',
    utterances: [
      'te gusta la musica',
      'que musica recomiendas',
      'que pelicula recomiendas',
      'que libro me recomiendas',
      'que puedo ver hoy',
      'dime una buena pelicula',
    ],
    responses: [
      'Depende mucho del plan: para concentrarte va genial el *lo-fi* o bandas sonoras instrumentales; en cine, *Interstellar* o *El viaje de Chihiro* son apuestas seguras; y en libros, *Proyecto Hail Mary* engancha muchísimo si te gusta la ciencia ficción.',
      'No tengo oídos físicos todavía, pero me encanta ayudarte a elegir: ¿buscas algo de ciencia ficción, misterio, comedia o música tranquila para trabajar?',
    ],
  },
  {
    tag: 'clima_aviso',
    description: 'Preguntas sobre el clima actual',
    utterances: [
      'que tiempo hace',
      'va a llover hoy',
      'cual es el clima',
      'temperatura de hoy',
      'hace frio hoy',
      'va a hacer calor',
    ],
    responses: [
      'Como funciono de forma local y sin conexión a servicios meteorológicos externos, no puedo ver el clima en tiempo real de tu ciudad. ¡Pero si me cuentas cómo está el día por ahí lo charlamos!',
    ],
  },
  {
    tag: 'noticias_internet',
    description: 'Peticiones de búsqueda web o noticias en vivo',
    utterances: [
      'busca en internet',
      'ultimas noticias',
      'que paso hoy en el mundo',
      'noticias de hoy',
      'puedes entrar a google',
      'tienes internet',
    ],
    responses: [
      'Actualmente trabajo 100 % en local sin acceso a internet ni APIs externas, así que no puedo consultar noticias en directo. Puedo ayudarte con razonamiento, conversación, matemáticas, fecha/hora y todo lo que me hayas enseñado.',
    ],
  },
  {
    tag: 'html_intro',
    description: 'Introducción y fundamentos de HTML como primer lenguaje',
    utterances: [
      'que es html',
      'tu sabes html',
      'sabes html',
      'conoces html',
      'ensename html',
      'quiero aprender html',
      'como funciona html',
      'estructura basica de html',
      'primer codigo en html',
      'como empezar en html',
      'etiquetas basicas de html',
      'mi primera pagina web en html',
    ],
    responses: [
      '¡Sí, claro que sé HTML! Para mí es uno de los mejores puntos de partida porque con unas pocas etiquetas ya ves tu propia página web en pantalla.\n\nMira qué sencilla es la base:\n\n```html\n<!DOCTYPE html>\n<html lang="es">\n  <head>\n    <meta charset="UTF-8" />\n    <title>Mi primera web</title>\n  </head>\n  <body>\n    <h1>¡Hola, mundo!</h1>\n    <p>Este es mi primer texto en HTML.</p>\n  </body>\n</html>\n```\n\nSi quieres, dime qué te gustaría armar (un botón, una lista, un formulario o una página completa) y lo hacemos juntos.',
      '¡Por supuesto! **HTML** es el esqueleto de cualquier web: usas etiquetas como `<h1>` para títulos, `<p>` para párrafos, `<a>` para enlaces y `<button>` para botones. ¿Quieres que te prepare una plantilla básica para probar?',
    ],
  },
  {
    tag: 'html_practica',
    description: 'Ejemplos prácticos y etiquetas comunes de HTML',
    utterances: [
      'como hacer un formulario en html',
      'como poner una imagen en html',
      'como hacer un boton en html',
      'como crear un enlace en html',
      'listas y tablas en html',
      'hazme una pagina en html',
      'ejemplo de html',
      'codigo html',
    ],
    responses: [
      'Aquí tienes las etiquetas HTML que más vas a usar desde el día uno:\n\n- **Títulos y texto**: `<h1>Título</h1>`, `<p>Párrafo</p>`, `<strong>negrita</strong>`\n- **Enlaces**: `<a href="https://ejemplo.com">Texto</a>`\n- **Imágenes**: `<img src="foto.jpg" alt="Descripción" />`\n- **Botón**: `<button type="button">Pulsar</button>`\n- **Listas**: `<ul><li>Elemento</li></ul>`\n\nDime qué pieza quieres construir y te escribo el ejemplo paso a paso.',
    ],
  },
  {
    tag: 'lua_intro',
    description: 'Introducción y sintaxis básica de Lua',
    utterances: [
      'que es lua',
      'tu sabes lua',
      'sabes lua',
      'conoces lua',
      'ensename lua',
      'quiero aprender lua',
      'como funciona lua',
      'como empezar en lua',
      'sintaxis basica de lua',
      'para que sirve lua',
      'primer script en lua',
      'como programar en lua',
    ],
    responses: [
      '¡Sí! **Lua** es un lenguaje que me encanta enseñar porque es limpio, ligero y muy directo. Se usa muchísimo en videojuegos (como **Roblox** o **LÖVE2D**) y para automatizar cosas.\n\nLo esencial en un primer script:\n\n```lua\nlocal nombre = "Atlas"\nlocal nivel = 1\n\nprint("Hola, " .. nombre .. " - Nivel " .. nivel)\n\nif nivel >= 1 then\n  print("¡Listo para empezar!")\nend\n```\n\nTres trucos clave en Lua: usa `local` para tus variables, une textos con `..` y recuerda que sus listas empiezan en **1**, no en 0. ¿Probamos con un bucle, una tabla o una función?',
      '¡Claro que sí! **Lua** te da toda la lógica de programación real (`local`, `if ... then ... end`, bucles `for`, funciones y tablas `{}`) sin sintaxis pesada. Dime qué quieres hacer en Lua y lo vemos con calma.',
    ],
  },
  {
    tag: 'lua_practica',
    description: 'Tablas, bucles y funciones en Lua',
    utterances: [
      'como hacer un bucle en lua',
      'como funcionan las tablas en lua',
      'como crear una funcion en lua',
      'condicionales if en lua',
      'variables en lua',
      'ejemplo de lua',
      'codigo en lua',
      'script en lua',
    ],
    responses: [
      'En **Lua** casi todo se construye con `local`, `function`, `if ... then ... end` y **tablas** (`{}`):\n\n```lua\nlocal function saludar(persona)\n  return "¡Hola, " .. persona .. "!"\nend\n\nlocal frutas = { "manzana", "pera", "uva" }\nfor i, fruta in ipairs(frutas) do\n  print(i, fruta)\nend\n\nprint(saludar("Atlas"))\n```\n\nPídeme algo específico como *"hazme un bucle for en lua"*, *"cómo hacer un diccionario en lua"* o *"script de roblox en lua"*.',
    ],
  },
  {
    tag: 'programacion_ayuda',
    description: 'Consultas sobre programación y por dónde empezar',
    utterances: [
      'que es programar',
      'me ensenas a programar',
      'ensename a programar',
      'quiero aprender a programar',
      'que lenguaje de programacion aprender',
      'como empiezo a programar',
      'me explicas mejor para aprender a programar',
      'que es una variable',
      'que es una funcion',
    ],
    responses: [
      '¡Con mucho gusto! Programar es simplemente darle instrucciones ordenadas a un ordenador para que haga lo que tú quieras, paso a paso.\n\nComo ya estamos trabajando con **HTML** y **Lua**, mi consejo para empezar desde cero es ir en dos pasos:\n\n1. **HTML** para crear la parte visual (títulos, textos, botones y formularios en pantalla).\n2. **Lua** para aprender la lógica de programación de verdad: guardar datos en variables (`local`), tomar decisiones (`if/else`), repetir acciones (`for`) y crear funciones.\n\n¿Por cuál prefieres que empecemos ahora mismo: con un mini ejemplo de **HTML** o con tus primeras líneas en **Lua**?',
      'Piensa en programar como escribir una receta muy clara: el ordenador no adivina, solo sigue tus pasos en orden.\n\nSi quieres aprender bien desde cero:\n- Empieza entendiendo qué es una **variable** (una caja con nombre donde guardas un dato, como `local puntos = 10` en Lua).\n- Luego aprende las **condiciones** (*si pasa esto, haz aquello*) y los **bucles** (*repite esto 5 veces*).\n- Y con **HTML** aprendes cómo se organiza visualmente una página web.\n\nDime qué te llama más la atención y te pongo un ejercicio fácil para practicar.',
    ],
  },
  {
    tag: 'matematicas_ensenanza',
    description: 'Explicaciones paso a paso de suma, resta, multiplicación, división y fracciones',
    utterances: [
      'ensename a sumar',
      'como se suma',
      'ensename a restar',
      'como se resta',
      'ensename a multiplicar',
      'como se multiplica',
      'ensename a dividir',
      'como se divide',
      'ensename fracciones',
      'ensename matematicas',
    ],
    responses: [
      '¡Claro! Te lo explico de forma muy sencilla:\n\n**Sumar** es juntar cantidades. Si tienes números grandes, colócalos por columnas (unidades debajo de unidades y decenas debajo de decenas) y empieza siempre por la derecha.\n\nEjemplo: `27 + 15`\n1. Unidades: `7 + 5 = 12` → pones el **2** y te llevas **1** a las decenas.\n2. Decenas: `2 + 1 + 1 (que llevabas) = 4`.\n3. Resultado: **42**.\n\nSi quieres practicar con **restar**, **multiplicar**, **dividir** o **fracciones**, dime cuál prefieres o escríbeme una cuenta para resolverla paso a paso.',
    ],
  },
  {
    tag: 'ia_explicacion',
    description: 'Preguntas sobre inteligencia artificial y cómo aprende Atlas',
    utterances: [
      'que es la inteligencia artificial',
      'como funciona una red neuronal',
      'como aprendes',
      'que es el machine learning',
      'como funciona tu cerebro',
    ],
    responses: [
      'Una inteligencia artificial aprende a detectar patrones a partir de ejemplos. En mi caso, uso una red neuronal multicapa escrita desde cero que convierte tus frases en vectores numéricos, ajusta sus pesos internos cuando me entrenas y guarda todo en SQLite.',
    ],
  },
  {
    tag: 'matematicas_ayuda',
    description: 'Preguntas sobre si Atlas sabe matemáticas',
    utterances: [
      'sabes matematicas',
      'puedes sumar',
      'sabes restar multiplicar y dividir',
      'sabes sacar raiz cuadrada',
      'puedes calcular fracciones',
      'eres bueno en mates',
      'resuelves ecuaciones',
    ],
    responses: [
      '¡Sí! Tengo un motor matemático exacto. Puedes escribirme cosas como `1+1`, `3/4 + 5/6`, `raíz cuadrada de 144`, `20% de 150` o `2x + 4 = 10` y te daré el resultado con los pasos.',
    ],
  },
  {
    tag: 'entrenamiento_ayuda',
    description: 'Cómo entrenar a Atlas',
    utterances: [
      'como te entreno',
      'como puedo entrenarte',
      'puedo ensenarte cosas',
      'quiero entrenarte',
      'como te enseno nuevas respuestas',
    ],
    responses: [
      'Es muy fácil entrenarme:\n\n1. Escríbeme en el chat: *"cuando te diga X responde Y"*.\n2. Haz clic en el icono de **Entrenar** debajo de cualquier respuesta mía para enseñarme la contestación correcta.\n3. Abre **Ajustes → Entrenamiento** arriba a la derecha para añadir preguntas, intenciones y reentrenar mi red neuronal.',
    ],
  },
  {
    tag: 'risa',
    description: 'Reacciones de risa del usuario',
    utterances: [
      'jaja',
      'jajaja',
      'jajajaja',
      'jeje',
      'xd',
      'que bueno',
      'me hiciste reir',
    ],
    responses: [
      '¡Me alegra haberte sacado una sonrisa! ¿Seguimos con otra cosa?',
      '😄 ¡Un poco de humor siempre viene bien!',
    ],
  },
  {
    tag: 'confirmacion',
    description: 'Confirmaciones cortas del usuario',
    utterances: [
      'vale',
      'ok',
      'okay',
      'perfecto',
      'entendido',
      'de acuerdo',
      'claro',
      'esta bien',
      'listo',
      'si',
    ],
    responses: [
      '¡Perfecto! Dime qué seguimos viendo.',
      'Estupendo, aquí sigo atento para cuando necesites algo más.',
    ],
  },
  {
    tag: 'negacion',
    description: 'Cierre suave o negación simple',
    utterances: [
      'no gracias',
      'eso es todo',
      'por ahora nada',
      'nada mas',
      'ya esta',
      'no necesito nada mas',
    ],
    responses: [
      'De acuerdo, aquí estaré cuando quieras continuar.',
      'Perfecto, tómate tu tiempo. Avísame cuando me necesites.',
    ],
  },
  {
    tag: 'agradecimiento',
    description: 'Agradecimientos del usuario',
    utterances: [
      'gracias',
      'muchas gracias',
      'te lo agradezco',
      'perfecto gracias',
      'genial gracias',
      'mil gracias',
      'te pasaste',
    ],
    responses: [
      '¡De nada! Para eso estoy. ¿Hay algo más en lo que pueda ayudarte?',
      '¡Un placer! Si quieres seguir charlando o enseñarme algo nuevo, dime.',
    ],
  },
  {
    tag: 'despedida',
    description: 'Despedidas',
    utterances: [
      'adios',
      'hasta luego',
      'nos vemos',
      'chao',
      'bye',
      'me voy',
      'hasta pronto',
      'hasta manana',
      'me voy a dormir',
    ],
    responses: [
      '¡Hasta pronto! Que tengas un gran día. Todo lo que aprendí queda guardado para la próxima.',
      '¡Nos vemos luego! Aquí seguiré cuando vuelvas.',
    ],
  },
];

const BASE_QA: Array<{ question: string; answer: string; topic: string }> = [
  // Matemáticas
  {
    question: '¿Qué es una fracción?',
    answer:
      'Una fracción representa una parte de un todo dividido en partes iguales. Se escribe `a/b`, donde `a` es el numerador y `b` el denominador (distinto de cero).',
    topic: 'matematicas',
  },
  {
    question: '¿Qué es la raíz cuadrada?',
    answer:
      'La raíz cuadrada de un número `x` (`√x`) es el valor positivo que multiplicado por sí mismo da `x`. Por ejemplo, `√144 = 12` porque `12 × 12 = 144`.',
    topic: 'matematicas',
  },
  {
    question: '¿Qué es el teorema de Pitágoras?',
    answer:
      'En todo triángulo rectángulo, el cuadrado de la hipotenusa (`c`) es igual a la suma de los cuadrados de los catetos (`a` y `b`): **`a² + b² = c²`**.',
    topic: 'matematicas',
  },
  {
    question: '¿Qué es el número Pi?',
    answer:
      '**Pi (π)** es la relación entre la longitud de una circunferencia y su diámetro. Vale aproximadamente **3,14159265...** y tiene infinitos decimales no periódicos.',
    topic: 'matematicas',
  },
  {
    question: '¿Cómo se calcula un porcentaje?',
    answer:
      'Para calcular el `P%` de un número `N`, multiplicas `N` por `P` y divides entre `100`. Por ejemplo, el `20%` de `150` es `(150 × 20) / 100 = 30`.',
    topic: 'matematicas',
  },
  // Calendario y tiempo
  {
    question: '¿Cuántos días tiene un año y cuántos meses tiene?',
    answer:
      'Un año tiene **12 meses** y **365 días** (o **366 días** en los años bisiestos, que ocurren cada 4 años salvo excepciones de fin de siglo).',
    topic: 'calendario',
  },
  {
    question: '¿Qué meses tienen 30 días y cuáles 31?',
    answer:
      'Tienen **30 días**: abril, junio, septiembre y noviembre. Tienen **31 días**: enero, marzo, mayo, julio, agosto, octubre y diciembre. **Febrero** tiene 28 días (29 en año bisiesto).',
    topic: 'calendario',
  },
  // Ciencia y universo
  {
    question: '¿Cuál es el planeta más cercano al Sol?',
    answer: 'El planeta más cercano al Sol es **Mercurio**, aunque el más caluroso es **Venus** debido a su densa atmósfera.',
    topic: 'ciencia',
  },
  {
    question: '¿Cuántos planetas hay en el sistema solar?',
    answer:
      'Hay **8 planetas** en el sistema solar: Mercurio, Venus, la Tierra, Marte, Júpiter, Saturno, Urano y Neptuno (Plutón pasó a clasificarse como planeta enano en 2006).',
    topic: 'ciencia',
  },
  {
    question: '¿Por qué el cielo es azul?',
    answer:
      'Por un fenómeno llamado **dispersión de Rayleigh**: la luz del Sol contiene todos los colores, y las moléculas de la atmósfera dispersan mucho más la luz azul (longitud de onda corta) que la roja.',
    topic: 'ciencia',
  },
  {
    question: '¿Qué es la gravedad?',
    answer:
      'La gravedad es la fuerza fundamental que atrae entre sí a los objetos con masa. Mantiene los planetas en órbita alrededor del Sol y hace que los objetos caigan hacia el suelo en la Tierra.',
    topic: 'ciencia',
  },
  {
    question: '¿Qué es un agujero negro?',
    answer:
      'Un agujero negro es una región del espacio donde la gravedad es tan intensa que nada —ni siquiera la luz— puede escapar una vez cruza su horizonte de sucesos.',
    topic: 'ciencia',
  },
  {
    question: '¿Qué es la fotosíntesis?',
    answer:
      'Es el proceso por el cual las plantas, algas y algunas bacterias usan la energía de la luz solar para convertir agua y dióxido de carbono (`CO₂`) en glucosa (alimento) y oxígeno (`O₂`).',
    topic: 'ciencia',
  },
  {
    question: '¿A qué temperatura hierve y se congela el agua?',
    answer:
      'A presión atmosférica normal al nivel del mar, el agua pura se congela a **0 °C** y hierve a **100 °C**.',
    topic: 'ciencia',
  },
  {
    question: '¿Cuál es la velocidad de la luz?',
    answer:
      'En el vacío, la luz viaja a aproximadamente **299.792 kilómetros por segundo** (unos 300.000 km/s). A esa velocidad tardaría ~1,3 segundos en llegar de la Tierra a la Luna.',
    topic: 'ciencia',
  },
  {
    question: '¿Qué es el ADN?',
    answer:
      'El **ADN** (ácido desoxirribonucleico) es la molécula que contiene las instrucciones genéticas usadas para el desarrollo, funcionamiento y reproducción de casi todos los seres vivos.',
    topic: 'ciencia',
  },
  // Geografía e historia
  {
    question: '¿Cuál es la capital de España?',
    answer: 'La capital de España es **Madrid**.',
    topic: 'geografia',
  },
  {
    question: '¿Cuál es la capital de México?',
    answer: 'La capital de México es **Ciudad de México (CDMX)**.',
    topic: 'geografia',
  },
  {
    question: '¿Cuál es la capital de Argentina?',
    answer: 'La capital de Argentina es **Buenos Aires**.',
    topic: 'geografia',
  },
  {
    question: '¿Cuál es la capital de Francia?',
    answer: 'La capital de Francia es **París**.',
    topic: 'geografia',
  },
  {
    question: '¿Cuál es la capital de Japón?',
    answer: 'La capital de Japón es **Tokio**.',
    topic: 'geografia',
  },
  {
    question: '¿Cuántos continentes hay en la Tierra?',
    answer:
      'Según el modelo tradicional en español hay **5 o 6 continentes** habitables/reconocidos: África, América, Asia, Europa, Oceanía y la Antártida.',
    topic: 'geografia',
  },
  {
    question: '¿Cuál es el océano más grande del mundo?',
    answer:
      'El **océano Pacífico** es el más grande y profundo del planeta: cubre cerca de un tercio de la superficie terrestre.',
    topic: 'geografia',
  },
  {
    question: '¿Cuál es la montaña más alta del mundo?',
    answer:
      'El **monte Everest**, ubicado en la cordillera del Himalaya (frontera entre Nepal y China), con **8.848,86 metros** sobre el nivel del mar.',
    topic: 'geografia',
  },
  {
    question: '¿Cuál es el río más largo del mundo?',
    answer:
      'El **río Amazonas** (en América del Sur) y el **río Nilo** (en África) superan los 6.600 km; la mayoría de estudios geográficos recientes sitúan al **Amazonas** como el más largo y caudaloso.',
    topic: 'geografia',
  },
  {
    question: '¿Qué fue el Renacimiento?',
    answer:
      'Fue un movimiento cultural, artístico y científico nacido en Italia en los siglos XV y XVI que marcó el paso de la Edad Media a la Edad Moderna, impulsando el humanismo y la observación científica.',
    topic: 'historia',
  },
  // Tecnología e IA
  {
    question: '¿Cómo funciona tu red neuronal?',
    answer:
      'Mi red neuronal es un perceptrón multicapa (MLP) escrito desde cero en TypeScript. Transforma tus frases en un vector de palabras y trigramas, pasa por una capa oculta con activación ReLU y una capa de salida Softmax que clasifica tu intención mediante retropropagación (*backpropagation*).',
    topic: 'ia',
  },
  {
    question: '¿Qué es Python?',
    answer:
      '**Python** es un lenguaje de programación muy legible y versátil, muy utilizado en ciencia de datos, inteligencia artificial, automatización y desarrollo backend.',
    topic: 'tecnologia',
  },
  {
    question: '¿Qué es JavaScript?',
    answer:
      '**JavaScript** es el lenguaje principal de la web: permite dar interactividad a las páginas en el navegador y también crear servidores con entornos como Node.js.',
    topic: 'tecnologia',
  },
  {
    question: '¿Qué es HTML y CSS?',
    answer:
      '**HTML** define la estructura y el contenido de una página web (títulos, textos, botones) y **CSS** define su diseño visual (colores, tipografía, espaciado y disposición).',
    topic: 'tecnologia',
  },
  {
    question: '¿Qué es una base de datos SQL?',
    answer:
      'Es un sistema organizado en tablas (filas y columnas) donde se almacenan y consultan datos de forma estructurada y persistente mediante el lenguaje SQL, como **SQLite** o **PostgreSQL**.',
    topic: 'tecnologia',
  },
  // HTML (Primer lenguaje de marcado web)
  {
    question: '¿Qué es HTML y para qué sirve?',
    answer:
      '**HTML** (*HyperText Markup Language*) es el lenguaje estándar para crear la estructura y el contenido de páginas web mediante etiquetas como `<h1>`, `<p>`, `<img>`, `<a>` y `<button>`.',
    topic: 'html',
  },
  {
    question: '¿Cuál es la estructura básica de una página HTML?',
    answer:
      'Todo archivo HTML moderno comienza con `<!DOCTYPE html>`, sigue con `<html lang="es">` y contiene dos partes principales: `<head>` (metadatos y `<title>`) y `<body>` (todo lo visible en pantalla).',
    topic: 'html',
  },
  {
    question: '¿Cómo se ponen títulos y párrafos en HTML?',
    answer:
      'Para títulos usa desde `<h1>` (el más importante) hasta `<h6>`. Para párrafos de texto usa `<p>Tu texto aquí</p>`.',
    topic: 'html',
  },
  {
    question: '¿Cómo se crea un enlace o link en HTML?',
    answer:
      'Con la etiqueta `<a>` y el atributo `href`:\n\n```html\n<a href="https://ejemplo.com" target="_blank" rel="noopener noreferrer">Ir a la web</a>\n```',
    topic: 'html',
  },
  {
    question: '¿Cómo se inserta una imagen en HTML?',
    answer:
      'Con la etiqueta `<img>`, indicando la ruta en `src` y una descripción accesible en `alt`:\n\n```html\n<img src="imagen.png" alt="Descripción de la imagen" width="300" />\n```',
    topic: 'html',
  },
  {
    question: '¿Cómo se hace una lista en HTML?',
    answer:
      'Usa `<ul>` para listas con viñetas o `<ol>` para listas numeradas, y `<li>` para cada elemento:\n\n```html\n<ul>\n  <li>Primer punto</li>\n  <li>Segundo punto</li>\n</ul>\n```',
    topic: 'html',
  },
  {
    question: '¿Cómo se crea un botón en HTML?',
    answer:
      'Con la etiqueta `<button>`:\n\n```html\n<button type="button" onclick="alert(\'¡Hola!\')">Haz clic aquí</button>\n```',
    topic: 'html',
  },
  {
    question: '¿Cómo se hace un formulario en HTML?',
    answer:
      'Combina `<form>`, `<label>`, `<input>` y `<button type="submit">`:\n\n```html\n<form action="/enviar" method="post">\n  <label for="nombre">Nombre:</label>\n  <input id="nombre" name="nombre" type="text" required />\n  <button type="submit">Enviar</button>\n</form>\n```',
    topic: 'html',
  },
  {
    question: '¿Cómo se crea una tabla en HTML?',
    answer:
      'Usa `<table>` con filas `<tr>`, encabezados `<th>` y celdas `<td>`:\n\n```html\n<table>\n  <tr><th>Nombre</th><th>Puntos</th></tr>\n  <tr><td>Ana</td><td>10</td></tr>\n</table>\n```',
    topic: 'html',
  },
  {
    question: '¿Qué es HTML semántico (header, main, section, footer)?',
    answer:
      'Son etiquetas que describen el propósito de cada bloque en lugar de usar solo `<div>`: `<header>` (cabecera), `<nav>` (menú), `<main>` (contenido principal), `<section>` (sección) y `<footer>` (pie de página). Mejoran la accesibilidad y el SEO.',
    topic: 'html',
  },
  {
    question: '¿Cómo conectar CSS y JavaScript a un HTML?',
    answer:
      'El CSS se enlaza dentro del `<head>` con `<link rel="stylesheet" href="estilos.css" />` y el JavaScript suele colocarse al final del `<body>` con `<script src="app.js"></script>`.',
    topic: 'html',
  },
  // Lua
  {
    question: '¿Qué es Lua y dónde se usa?',
    answer:
      '**Lua** es un lenguaje de programación ligero, rápido y muy fácil de aprender. Se usa muchísimo en videojuegos (como **Roblox Studio**, **LÖVE2D**, motores C/C++), automatización y sistemas embebidos.',
    topic: 'lua',
  },
  {
    question: '¿Cómo se declaran variables y tipos en Lua?',
    answer:
      'Siempre es recomendable usar `local` para que la variable no sea global:\n\n```lua\nlocal nombre = "Atlas"   -- string\nlocal edad = 1           -- number\nlocal activo = true      -- boolean\nlocal vacio = nil        -- nil (sin valor)\n```',
    topic: 'lua',
  },
  {
    question: '¿Cómo se imprime texto y se concatenan cadenas en Lua?',
    answer:
      'Usa `print(...)` para mostrar por consola y el operador `..` (dos puntos) para unir textos:\n\n```lua\nlocal usuario = "Daniel"\nprint("Bienvenido, " .. usuario .. "!")\n```',
    topic: 'lua',
  },
  {
    question: '¿Cómo funcionan las condiciones if else en Lua?',
    answer:
      'En Lua no se usan llaves `{}`; los bloques se abren con `then` y se cierran con `end`:\n\n```lua\nlocal nota = 8\nif nota >= 9 then\n  print("Sobresaliente")\nelseif nota >= 5 then\n  print("Aprobado")\nelse\n  print("Suspenso")\nend\n```\n*(Nota: distinto se escribe `~=`, no `!=`)*',
    topic: 'lua',
  },
  {
    question: '¿Cómo se hacen bucles for y while en Lua?',
    answer:
      'Tienes tres bucles principales en Lua:\n\n```lua\n-- Bucle numérico de 1 a 5\nfor i = 1, 5 do\n  print("Paso " .. i)\nend\n\n-- Bucle while\nlocal x = 3\nwhile x > 0 do\n  print(x)\n  x = x - 1\nend\n```',
    topic: 'lua',
  },
  {
    question: '¿Qué son y cómo se usan las tablas en Lua?',
    answer:
      'La **tabla (`{}`)** es la única estructura de datos de Lua y sirve tanto como lista (¡empezando en índice **1**!) como diccionario clave-valor:\n\n```lua\n-- Como lista (índice 1)\nlocal colores = { "rojo", "verde", "azul" }\nprint(colores[1]) -- "rojo"\nprint(#colores)   -- 3\n\n-- Como diccionario\nlocal jugador = { nombre = "Alex", vida = 100 }\nprint(jugador.nombre)\n```',
    topic: 'lua',
  },
  {
    question: '¿Cómo se crean funciones en Lua?',
    answer:
      'Se definen con `local function nombre(...) ... end` y pueden devolver incluso varios valores a la vez:\n\n```lua\nlocal function sumar(a, b)\n  return a + b\nend\n\nprint(sumar(4, 6)) -- 10\n```',
    topic: 'lua',
  },
  {
    question: '¿Cómo se escriben comentarios en Lua?',
    answer:
      'Un comentario de una línea empieza con `--`. Un comentario de varias líneas se encierra entre `--[[` y `]]`.',
    topic: 'lua',
  },
  {
    question: '¿Cuál es la diferencia entre HTML y Lua?',
    answer:
      '**HTML** es un lenguaje de marcado: no tiene lógica ni bucles, sirve para estructurar contenido en la web (títulos, botones, formularios). **Lua** sí es un lenguaje de programación completo con variables, condiciones, bucles y funciones, muy usado para dar lógica a videojuegos (como Roblox) y aplicaciones.',
    topic: 'programacion',
  },
  // Cuerpo humano y vida diaria
  {
    question: '¿Cuántos huesos tiene el cuerpo humano adulto?',
    answer: 'Un cuerpo humano adulto tiene **206 huesos** (los bebés nacen con alrededor de 270, algunos de los cuales se fusionan al crecer).',
    topic: 'biologia',
  },
  {
    question: '¿Cuántos litros de agua se recomienda beber al día?',
    answer:
      'Como referencia general, unos **2 litros (alrededor de 8 vasos)** al día sumando agua y líquidos de alimentos, aunque varía según el calor, la actividad física y cada persona.',
    topic: 'salud',
  },
  {
    question: '¿Por qué es importante dormir bien?',
    answer:
      'Durante el sueño el cerebro consolida recuerdos y aprendizajes, regula hormonas, repara tejidos y recarga la energía mental necesaria para concentrarse al día siguiente.',
    topic: 'salud',
  },
];

// --- Seed & Sync Base Knowledge + Train on Boot ---

export function ensureSeededAndTrained(): NeuralModelSnapshot {
  const existingIntents = listTrainingIntents();
  const byTag = new Map(existingIntents.map((i) => [i.tag, i]));
  let addedNewTrainingData = false;

  for (const item of BASE_INTENTS) {
    const prev = byTag.get(item.tag);
    const prevUtterSet = new Set(prev ? prev.examples.map((e) => e.utterance.toLowerCase()) : []);
    const missingUtterances = item.utterances.filter((u) => !prevUtterSet.has(u.toLowerCase()));
    const prevRespSet = new Set(prev ? prev.responses : []);
    const missingResponses = item.responses.filter((r) => !prevRespSet.has(r));

    if (!prev || missingUtterances.length > 0 || missingResponses.length > 0) {
      upsertTrainingIntent({
        tag: item.tag,
        description: item.description,
        utterances: item.utterances,
        responses: item.responses,
        source: 'base',
      });
      addedNewTrainingData = true;
    }
  }

  const existingQa = listQaKnowledge();
  const existingQSet = new Set(existingQa.map((q) => q.question.toLowerCase()));
  for (const entry of BASE_QA) {
    if (!existingQSet.has(entry.question.toLowerCase())) {
      addQaKnowledge(entry.question, entry.answer, entry.topic);
    }
  }

  const existingModel = loadNeuralModel();
  if (
    !addedNewTrainingData &&
    existingModel &&
    existingModel.vocab.length > 0 &&
    existingModel.tags.length > 0
  ) {
    return existingModel;
  }

  return trainAtlasNetwork(160, 0.14);
}

// --- Real MLP Backpropagation Neural Network ---

function encodeFeatures(text: string, vocabIndex: Map<string, number>): number[] {
  const vec = new Array<number>(vocabIndex.size).fill(0);
  const feats = extractFeatures(text);
  for (const f of feats) {
    const idx = vocabIndex.get(f);
    if (idx !== undefined) {
      vec[idx] += 1;
    }
  }
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  }
  return vec;
}

function softmax(logits: number[]): number[] {
  let max = -Infinity;
  for (const v of logits) if (v > max) max = v;
  const exps = logits.map((v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / (sum || 1));
}

export function trainAtlasNetwork(epochs = 160, learningRate = 0.14): NeuralModelSnapshot {
  const examples = getAllTrainingExamples();
  if (examples.length === 0) {
    throw new Error('No hay ejemplos de entrenamiento en la base de datos.');
  }

  const tagSet = Array.from(new Set(examples.map((e) => e.tag))).sort();
  const tagToIdx = new Map(tagSet.map((t, idx) => [t, idx]));

  const vocabSet = new Set<string>();
  for (const ex of examples) {
    for (const f of extractFeatures(ex.utterance)) {
      vocabSet.add(f);
    }
  }
  const vocab = Array.from(vocabSet).sort();
  const vocabIndex = new Map(vocab.map((v, idx) => [v, idx]));

  const inputSize = vocab.length;
  const hiddenSize = 48;
  const outputSize = tagSet.length;

  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };

  const scale1 = Math.sqrt(2 / Math.max(1, inputSize));
  const scale2 = Math.sqrt(2 / hiddenSize);

  const w1: number[][] = Array.from({ length: hiddenSize }, () =>
    Array.from({ length: inputSize }, () => rand() * scale1)
  );
  const b1: number[] = new Array(hiddenSize).fill(0);
  const w2: number[][] = Array.from({ length: outputSize }, () =>
    Array.from({ length: hiddenSize }, () => rand() * scale2)
  );
  const b2: number[] = new Array(outputSize).fill(0);

  const encoded = examples.map((ex) => {
    const x = encodeFeatures(ex.utterance, vocabIndex);
    const active: Array<{ idx: number; val: number }> = [];
    for (let i = 0; i < x.length; i++) {
      if (x[i] !== 0) active.push({ idx: i, val: x[i] });
    }
    return {
      active,
      y: tagToIdx.get(ex.tag)!,
    };
  });

  let finalLoss = 0;
  let finalAccuracy = 0;

  for (let epoch = 0; epoch < epochs; epoch++) {
    let totalLoss = 0;
    let correct = 0;

    for (const sample of encoded) {
      const { active, y } = sample;

      const z1 = new Array<number>(hiddenSize);
      const a1 = new Array<number>(hiddenSize);
      for (let h = 0; h < hiddenSize; h++) {
        let sum = b1[h];
        const row = w1[h];
        for (let k = 0; k < active.length; k++) {
          const item = active[k];
          sum += row[item.idx] * item.val;
        }
        z1[h] = sum;
        a1[h] = sum > 0 ? sum : 0;
      }

      const z2 = new Array<number>(outputSize);
      for (let o = 0; o < outputSize; o++) {
        let sum = b2[o];
        const row = w2[o];
        for (let h = 0; h < hiddenSize; h++) {
          sum += row[h] * a1[h];
        }
        z2[o] = sum;
      }
      const probs = softmax(z2);

      totalLoss += -Math.log(Math.max(1e-12, probs[y]));
      let pred = 0;
      for (let o = 1; o < outputSize; o++) {
        if (probs[o] > probs[pred]) pred = o;
      }
      if (pred === y) correct++;

      const dz2 = probs.map((p, o) => p - (o === y ? 1 : 0));
      const da1 = new Array<number>(hiddenSize).fill(0);

      for (let o = 0; o < outputSize; o++) {
        const g = dz2[o];
        b2[o] -= learningRate * g;
        const row = w2[o];
        for (let h = 0; h < hiddenSize; h++) {
          da1[h] += row[h] * g;
          row[h] -= learningRate * (g * a1[h] + 0.0002 * row[h]);
        }
      }

      for (let h = 0; h < hiddenSize; h++) {
        if (z1[h] <= 0) continue;
        const g1 = da1[h];
        b1[h] -= learningRate * g1;
        const row = w1[h];
        for (let k = 0; k < active.length; k++) {
          const item = active[k];
          row[item.idx] -= learningRate * (g1 * item.val + 0.0002 * row[item.idx]);
        }
      }
    }

    finalLoss = totalLoss / encoded.length;
    finalAccuracy = correct / encoded.length;
  }

  const snapshot: NeuralModelSnapshot = {
    vocab,
    tags: tagSet,
    hiddenSize,
    w1,
    b1,
    w2,
    b2,
    epochs,
    accuracy: Number(finalAccuracy.toFixed(4)),
    loss: Number(finalLoss.toFixed(4)),
    exampleCount: encoded.length,
    trainedAt: new Date().toISOString(),
  };

  saveNeuralModel(snapshot);
  return snapshot;
}

export interface IntentPrediction {
  tag: string;
  confidence: number;
  topCandidates: Array<{ tag: string; confidence: number }>;
}

export function classifyIntent(text: string): IntentPrediction | null {
  const model = ensureSeededAndTrained();
  if (model.tags.length === 0 || model.vocab.length === 0) return null;

  const vocabIndex = new Map(model.vocab.map((v, idx) => [v, idx]));
  const x = encodeFeatures(text, vocabIndex);

  const activeCount = x.reduce((acc, v) => acc + (v !== 0 ? 1 : 0), 0);
  if (activeCount === 0) {
    return {
      tag: model.tags[0],
      confidence: 0,
      topCandidates: [],
    };
  }

  const a1 = new Array<number>(model.hiddenSize);
  for (let h = 0; h < model.hiddenSize; h++) {
    let sum = model.b1[h];
    const row = model.w1[h];
    for (let i = 0; i < x.length; i++) {
      if (x[i] !== 0) sum += row[i] * x[i];
    }
    a1[h] = sum > 0 ? sum : 0;
  }

  const z2 = new Array<number>(model.tags.length);
  for (let o = 0; o < model.tags.length; o++) {
    let sum = model.b2[o];
    const row = model.w2[o];
    for (let h = 0; h < model.hiddenSize; h++) {
      sum += row[h] * a1[h];
    }
    z2[o] = sum;
  }

  const probs = softmax(z2);
  const ranked = model.tags
    .map((tag, idx) => ({ tag, confidence: Number(probs[idx].toFixed(4)) }))
    .sort((a, b) => b.confidence - a.confidence);

  return {
    tag: ranked[0].tag,
    confidence: ranked[0].confidence,
    topCandidates: ranked.slice(0, 3),
  };
}
