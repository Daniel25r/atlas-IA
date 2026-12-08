/**
 * Motor Matemático Determinista de Atlas
 * Resuelve aritmética básica, fracciones exactas, potencias, raíces, porcentajes,
 * funciones científicas y ecuaciones lineales de 1 variable sin usar eval().
 */

export type MathTopic =
  | 'aritmetica'
  | 'fracciones'
  | 'raices_potencias'
  | 'porcentajes'
  | 'ecuacion'
  | 'funciones';

export interface MathSolution {
  recognized: boolean;
  expression: string;
  topic: MathTopic;
  exactFraction: string | null;
  mixedNumber: string | null;
  decimalValue: string;
  steps: string[];
  formattedSummary: string;
}

// --- Exact Rational Arithmetic ---

interface Rational {
  n: bigint;
  d: bigint;
}

function absBig(a: bigint): bigint {
  return a < 0n ? -a : a;
}

function gcdBig(a: bigint, b: bigint): bigint {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function makeRational(n: bigint, d: bigint): Rational {
  if (d === 0n) throw new Error('División por cero.');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcdBig(n, d);
  return { n: n / g, d: d / g };
}

function parseDecimalToRational(str: string): Rational {
  const clean = str.trim();
  if (!clean.includes('.')) {
    return makeRational(BigInt(clean), 1n);
  }
  const [intPart, decPart] = clean.split('.');
  const sign = intPart.startsWith('-') ? -1n : 1n;
  const absInt = intPart.replace(/^-/, '') || '0';
  const digits = `${absInt}${decPart}`;
  const scale = 10n ** BigInt(decPart.length);
  return makeRational(sign * BigInt(digits), scale);
}

function addR(a: Rational, b: Rational): Rational {
  return makeRational(a.n * b.d + b.n * a.d, a.d * b.d);
}
function subR(a: Rational, b: Rational): Rational {
  return makeRational(a.n * b.d - b.n * a.d, a.d * b.d);
}
function mulR(a: Rational, b: Rational): Rational {
  return makeRational(a.n * b.n, a.d * b.d);
}
function divR(a: Rational, b: Rational): Rational {
  if (b.n === 0n) throw new Error('No se puede dividir entre cero.');
  return makeRational(a.n * b.d, a.d * b.n);
}

function rationalToNumber(r: Rational): number {
  return Number(r.n) / Number(r.d);
}

function formatRational(r: Rational): string {
  return r.d === 1n ? r.n.toString() : `${r.n.toString()}/${r.d.toString()}`;
}

function formatMixed(r: Rational): string | null {
  if (r.d === 1n || absBig(r.n) < r.d) return null;
  const sign = r.n < 0n ? '-' : '';
  const absN = absBig(r.n);
  const whole = absN / r.d;
  const rem = absN % r.d;
  if (rem === 0n) return null;
  return `${sign}${whole.toString()} ${rem.toString()}/${r.d.toString()}`;
}

function isPerfectSquareBig(val: bigint): bigint | null {
  if (val < 0n) return null;
  if (val === 0n || val === 1n) return val;
  let low = 1n;
  let high = val;
  while (low <= high) {
    const mid = (low + high) >> 1n;
    const sq = mid * mid;
    if (sq === val) return mid;
    if (sq < val) low = mid + 1n;
    else high = mid - 1n;
  }
  return null;
}

function formatNumberClean(num: number): string {
  if (!Number.isFinite(num)) throw new Error('Resultado fuera de rango numérico.');
  if (Math.abs(num) < 1e-12) return '0';
  if (Number.isInteger(num)) return num.toString();
  return Number(num.toFixed(10)).toString();
}

// --- Value Representation (Exact Rational when possible, Float fallback for irrationals) ---

interface CalcVal {
  exact: Rational | null;
  approx: number;
}

function fromRational(r: Rational): CalcVal {
  return { exact: r, approx: rationalToNumber(r) };
}

function fromApprox(x: number): CalcVal {
  if (!Number.isFinite(x)) throw new Error('Operación matemática indefinida o fuera de rango.');
  return { exact: null, approx: x };
}

// --- Natural Language Spanish Preprocessor ---

const WORD_FRACTIONS: Array<[RegExp, string]> = [
  [/\bun\s+medio\b/gi, '(1/2)'],
  [/\buna\s+mitad\b/gi, '(1/2)'],
  [/\bun\s+tercio\b/gi, '(1/3)'],
  [/\bdos\s+tercios\b/gi, '(2/3)'],
  [/\bun\s+cuarto\b/gi, '(1/4)'],
  [/\btres\s+cuartos\b/gi, '(3/4)'],
  [/\bun\s+quinto\b/gi, '(1/5)'],
  [/\bdos\s+quintos\b/gi, '(2/5)'],
  [/\btres\s+quintos\b/gi, '(3/5)'],
  [/\bcuatro\s+quintos\b/gi, '(4/5)'],
  [/\bun\s+sexto\b/gi, '(1/6)'],
  [/\bcinco\s+sextos\b/gi, '(5/6)'],
  [/\bun\s+octavo\b/gi, '(1/8)'],
  [/\btres\s+octavos\b/gi, '(3/8)'],
  [/\bcinco\s+octavos\b/gi, '(5/8)'],
  [/\bsiete\s+octavos\b/gi, '(7/8)'],
  [/\bun\s+d[eé]cimo\b/gi, '(1/10)'],
];

function preprocessNaturalMath(raw: string): { expr: string; useDegrees: boolean } {
  let s = raw.trim();
  const useDegrees = /°|grados?\b/i.test(s);

  // Strip common conversational prefixes
  s = s.replace(
    /^(?:atlas[,:\s]+)?(?:por favor[,:\s]+)?(?:dime\s+)?(?:cu[aá]nto\s+es|cu[aá]nto\s+da|calcula(?:r)?|resuelve|simplifica|eval[uú]a|halla|encuentra|obt[eé]n|haz(?:me)?\s+(?:la\s+)?(?:cuenta|operaci[oó]n)?(?:\s+de)?)\s+/i,
    ''
  );
  s = s.replace(/[¿?¡!]+/g, '').trim();

  for (const [pattern, rep] of WORD_FRACTIONS) {
    s = s.replace(pattern, rep);
  }

  // Handle "la raíz cuadrada de X" / "raiz cubica de X"
  s = s.replace(/ra[ií]z\s+cuadrada\s+de\s+([0-9.,/()\s+-]+)/gi, (_m, inner) => `sqrt(${inner.trim()})`);
  s = s.replace(/ra[ií]z\s+c[uú]bica\s+de\s+([0-9.,/()\s+-]+)/gi, (_m, inner) => `cbrt(${inner.trim()})`);
  s = s.replace(/ra[ií]z\s+de\s+([0-9.,/()\s+-]+)/gi, (_m, inner) => `sqrt(${inner.trim()})`);

  // Handle "la mitad de X", "el doble de X", "el triple de X"
  s = s.replace(/\b(?:la\s+)?mitad\s+de\s+([0-9.,/()\s]+)/gi, (_m, x) => `((${x.trim()})/2)`);
  s = s.replace(/\b(?:el\s+)?doble\s+de\s+([0-9.,/()\s]+)/gi, (_m, x) => `(2*(${x.trim()}))`);
  s = s.replace(/\b(?:el\s+)?triple\s+de\s+([0-9.,/()\s]+)/gi, (_m, x) => `(3*(${x.trim()}))`);

  // Handle percentages: "20% de 150" -> "(20/100)*150"
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*%\s*de\s*/gi, '($1/100)*');
  // Handle "100 + 15%" or "100 - 15%"
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*([+-])\s*(\d+(?:[.,]\d+)?)\s*%/g, '($1 $2 ($1 * $3 / 100))');
  // Standalone "25%" -> "(25/100)"
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*%/g, '($1/100)');

  // Handle Spanish operation words
  s = s.replace(/^(?:suma(?:r)?|sumar)\s+(.+?)\s+(?:y|con|m[aá]s)\s+(.+)$/i, '$1 + $2');
  s = s.replace(/^(?:resta(?:r)?)\s+(.+?)\s+(?:menos|y)\s+(.+)$/i, '$1 - $2');
  s = s.replace(/^(?:multiplica(?:r)?)\s+(.+?)\s+(?:por|y)\s+(.+)$/i, '$1 * $2');
  s = s.replace(/^(?:divide|dividir)\s+(.+?)\s+(?:entre|por|para)\s+(.+)$/i, '$1 / $2');

  s = s
    .replace(/\bm[aá]s\b/gi, '+')
    .replace(/\bmenos\b/gi, '-')
    .replace(/\bpor\b/gi, '*')
    .replace(/\bmultiplicado\s+por\b/gi, '*')
    .replace(/\bentre\b/gi, '/')
    .replace(/\bdividido\s+(?:entre|por)\b/gi, '/')
    .replace(/\belevado\s+a(?:\s+la)?\b/gi, '^')
    .replace(/\bal\s+cuadrado\b/gi, '^2')
    .replace(/\bal\s+cubo\b/gi, '^3');

  // Unicode operators & decimal commas
  s = s
    .replace(/[×·]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/g, 'pi')
    .replace(/°/g, '')
    .replace(/(\d),(\d)/g, '$1.$2');

  // Implicit multiplication: "2(3+4)" -> "2*(3+4)", "2pi" -> "2*pi", "2x" -> "2*x"
  s = s.replace(/(\d)\s*\(/g, '$1*(');
  s = s.replace(/\)\s*(\d)/g, ')*$1');
  s = s.replace(/\)\s*\(/g, ')*(');
  s = s.replace(/(\d)\s*([a-zA-Z])/g, '$1*$2');

  return { expr: s.trim(), useDegrees };
}

// --- Tokenizer & Recursive Descent Parser ---

type Token =
  | { type: 'num'; value: string }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      let dots = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dots++;
        if (dots > 1) throw new Error('Número decimal mal formado.');
        num += expr[i++];
      }
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        id += expr[i++];
      }
      tokens.push({ type: 'ident', value: id.toLowerCase() });
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === '*' && expr[i + 1] === '*') {
      tokens.push({ type: 'op', value: '^' });
      i += 2;
      continue;
    }
    if ('+-*/^!%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Símbolo no soportado en expresión: "${ch}"`);
  }
  return tokens;
}

class ExpressionEvaluator {
  private tokens: Token[];
  private pos = 0;
  private steps: string[] = [];
  private useDegrees: boolean;
  public hasFraction = false;
  public hasRootOrPower = false;
  public hasFunction = false;

  constructor(tokens: Token[], useDegrees: boolean) {
    this.tokens = tokens;
    this.useDegrees = useDegrees;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  evaluate(): { value: CalcVal; steps: string[] } {
    if (this.tokens.length === 0) throw new Error('Expresión vacía.');
    const value = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new Error('Sintaxis matemática incompleta o inesperada.');
    }
    return { value, steps: this.steps };
  }

  private parseAddSub(): CalcVal {
    let left = this.parseMulDiv();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseMulDiv();
        if (left.exact && right.exact) {
          const res = tok.value === '+' ? addR(left.exact, right.exact) : subR(left.exact, right.exact);
          this.steps.push(
            `${formatRational(left.exact)} ${tok.value} ${formatRational(right.exact)} = ${formatRational(res)}`
          );
          left = fromRational(res);
        } else {
          const res = tok.value === '+' ? left.approx + right.approx : left.approx - right.approx;
          this.steps.push(
            `${formatNumberClean(left.approx)} ${tok.value} ${formatNumberClean(right.approx)} = ${formatNumberClean(res)}`
          );
          left = fromApprox(res);
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): CalcVal {
    let left = this.parsePower();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/' || tok.value === '%')) {
        this.consume();
        const right = this.parsePower();
        if (tok.value === '/') {
          this.hasFraction = true;
          if (left.exact && right.exact) {
            const res = divR(left.exact, right.exact);
            if (left.exact.d === 1n && right.exact.d === 1n && res.d > 1n) {
              // Exact fraction literal like 3/4
              left = fromRational(res);
            } else {
              this.steps.push(
                `${formatRational(left.exact)} ÷ ${formatRational(right.exact)} = ${formatRational(res)}`
              );
              left = fromRational(res);
            }
          } else {
            if (right.approx === 0) throw new Error('No se puede dividir entre cero.');
            const res = left.approx / right.approx;
            this.steps.push(
              `${formatNumberClean(left.approx)} ÷ ${formatNumberClean(right.approx)} = ${formatNumberClean(res)}`
            );
            left = fromApprox(res);
          }
        } else if (tok.value === '*') {
          if (left.exact && right.exact) {
            const res = mulR(left.exact, right.exact);
            this.steps.push(
              `${formatRational(left.exact)} × ${formatRational(right.exact)} = ${formatRational(res)}`
            );
            left = fromRational(res);
          } else {
            const res = left.approx * right.approx;
            this.steps.push(
              `${formatNumberClean(left.approx)} × ${formatNumberClean(right.approx)} = ${formatNumberClean(res)}`
            );
            left = fromApprox(res);
          }
        } else {
          // Modulo %
          if (right.approx === 0) throw new Error('Módulo por cero no permitido.');
          const res = left.approx % right.approx;
          this.steps.push(`${formatNumberClean(left.approx)} mod ${formatNumberClean(right.approx)} = ${formatNumberClean(res)}`);
          left = fromApprox(res);
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parsePower(): CalcVal {
    const base = this.parseUnary();
    const tok = this.peek();
    if (tok?.type === 'op' && tok.value === '^') {
      this.consume();
      this.hasRootOrPower = true;
      const exp = this.parsePower(); // right-associative
      if (base.exact && exp.exact && exp.exact.d === 1n && absBig(exp.exact.n) <= 20n) {
        const e = Number(exp.exact.n);
        if (e >= 0) {
          const res = makeRational(base.exact.n ** BigInt(e), base.exact.d ** BigInt(e));
          this.steps.push(`${formatRational(base.exact)}^${e} = ${formatRational(res)}`);
          return fromRational(res);
        } else {
          if (base.exact.n === 0n) throw new Error('0 elevado a exponente negativo es indefinido.');
          const posE = BigInt(-e);
          const res = makeRational(base.exact.d ** posE, base.exact.n ** posE);
          this.steps.push(`${formatRational(base.exact)}^(${e}) = ${formatRational(res)}`);
          return fromRational(res);
        }
      }
      const res = Math.pow(base.approx, exp.approx);
      this.steps.push(
        `${formatNumberClean(base.approx)}^${formatNumberClean(exp.approx)} = ${formatNumberClean(res)}`
      );
      return fromApprox(res);
    }
    return base;
  }

  private parseUnary(): CalcVal {
    const tok = this.peek();
    if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      this.consume();
      const val = this.parseUnary();
      if (tok.value === '-') {
        if (val.exact) return fromRational(makeRational(-val.exact.n, val.exact.d));
        return fromApprox(-val.approx);
      }
      return val;
    }
    return this.parsePostfix();
  }

  private parsePostfix(): CalcVal {
    let val = this.parsePrimary();
    while (true) {
      const tok = this.peek();
      if (tok?.type !== 'op' || tok.value !== '!') break;
      this.consume();
      this.hasFunction = true;
      if (!val.exact || val.exact.d !== 1n || val.exact.n < 0n || val.exact.n > 20n) {
        throw new Error('El factorial solo admite enteros entre 0 y 20.');
      }
      let fact = 1n;
      for (let k = 2n; k <= val.exact.n; k++) fact *= k;
      this.steps.push(`${val.exact.n.toString()}! = ${fact.toString()}`);
      val = fromRational(makeRational(fact, 1n));
    }
    return val;
  }

  private parsePrimary(): CalcVal {
    const tok = this.peek();
    if (!tok) throw new Error('Falta un operando en la expresión.');

    if (tok.type === 'num') {
      this.consume();
      return fromRational(parseDecimalToRational(tok.value));
    }

    if (tok.type === 'lparen') {
      this.consume();
      const inner = this.parseAddSub();
      const close = this.peek();
      if (close?.type !== 'rparen') {
        throw new Error('Falta un paréntesis de cierre ")".');
      }
      this.consume();
      return inner;
    }

    if (tok.type === 'ident') {
      this.consume();
      const name = tok.value;

      if (name === 'pi') {
        this.hasFunction = true;
        return fromApprox(Math.PI);
      }
      if (name === 'e') {
        this.hasFunction = true;
        return fromApprox(Math.E);
      }

      // Function call: must have '('
      if (this.peek()?.type !== 'lparen') {
        throw new Error(`Identificador desconocido: "${name}"`);
      }
      this.consume();
      const arg = this.parseAddSub();
      if (this.peek()?.type !== 'rparen') {
        throw new Error(`Falta cerrar paréntesis en ${name}(...)`);
      }
      this.consume();

      if (name === 'sqrt' || name === 'raiz') {
        this.hasRootOrPower = true;
        if (arg.approx < 0) {
          throw new Error('La raíz cuadrada de un número negativo no es un número real.');
        }
        if (arg.exact) {
          const sqN = isPerfectSquareBig(arg.exact.n);
          const sqD = isPerfectSquareBig(arg.exact.d);
          if (sqN !== null && sqD !== null) {
            const r = makeRational(sqN, sqD);
            this.steps.push(`√(${formatRational(arg.exact)}) = ${formatRational(r)} (raíz exacta)`);
            return fromRational(r);
          }
        }
        const res = Math.sqrt(arg.approx);
        this.steps.push(`√(${formatNumberClean(arg.approx)}) ≈ ${formatNumberClean(res)}`);
        return fromApprox(res);
      }

      if (name === 'cbrt') {
        this.hasRootOrPower = true;
        const res = Math.cbrt(arg.approx);
        this.steps.push(`∛(${formatNumberClean(arg.approx)}) ≈ ${formatNumberClean(res)}`);
        return fromApprox(res);
      }

      this.hasFunction = true;
      const rad = this.useDegrees ? (arg.approx * Math.PI) / 180 : arg.approx;

      switch (name) {
        case 'abs': {
          if (arg.exact) {
            const r = makeRational(absBig(arg.exact.n), arg.exact.d);
            this.steps.push(`|${formatRational(arg.exact)}| = ${formatRational(r)}`);
            return fromRational(r);
          }
          return fromApprox(Math.abs(arg.approx));
        }
        case 'sin':
        case 'sen':
          return fromApprox(Math.sin(rad));
        case 'cos':
          return fromApprox(Math.cos(rad));
        case 'tan':
          return fromApprox(Math.tan(rad));
        case 'log':
        case 'log10':
          if (arg.approx <= 0) throw new Error('El logaritmo solo está definido para números positivos.');
          return fromApprox(Math.log10(arg.approx));
        case 'ln':
          if (arg.approx <= 0) throw new Error('El logaritmo natural solo está definido para números positivos.');
          return fromApprox(Math.log(arg.approx));
        case 'round':
          return fromRational(makeRational(BigInt(Math.round(arg.approx)), 1n));
        case 'floor':
          return fromRational(makeRational(BigInt(Math.floor(arg.approx)), 1n));
        case 'ceil':
          return fromRational(makeRational(BigInt(Math.ceil(arg.approx)), 1n));
        default:
          throw new Error(`Función matemática no soportada: "${name}"`);
      }
    }

    throw new Error('Expresión matemática no válida.');
  }
}

// --- Simple Linear Equation Solver: ax + b = cx + d ---

function trySolveLinearEquation(expr: string): MathSolution | null {
  if (!expr.includes('=')) return null;
  const parts = expr.split('=');
  if (parts.length !== 2) return null;
  if (!/\bx\b/i.test(expr)) return null;

  // Evaluate side f(x) at x=0 and x=1 using our deterministic evaluator
  const evalAt = (side: string, xVal: string): Rational => {
    const sub = side.replace(/\bx\b/gi, `(${xVal})`);
    const tokens = tokenize(sub);
    const ev = new ExpressionEvaluator(tokens, false);
    const res = ev.evaluate().value;
    if (!res.exact) throw new Error('Solo ecuaciones lineales con coeficientes racionales.');
    return res.exact;
  };

  try {
    const left0 = evalAt(parts[0], '0');
    const left1 = evalAt(parts[0], '1');
    const right0 = evalAt(parts[1], '0');
    const right1 = evalAt(parts[1], '1');

    // Check linearity at x=2
    const left2 = evalAt(parts[0], '2');
    const right2 = evalAt(parts[1], '2');
    const aL = subR(left1, left0);
    const aL2 = subR(left2, left1);
    const aR = subR(right1, right0);
    const aR2 = subR(right2, right1);
    if (aL.n * aL2.d !== aL2.n * aL.d || aR.n * aR2.d !== aR2.n * aR.d) {
      return null;
    }

    const coefX = subR(aL, aR); // (aL - aR)x = right0 - left0
    const rhs = subR(right0, left0);

    if (coefX.n === 0n) {
      const msg =
        rhs.n === 0n
          ? 'La ecuación es una identidad: tiene infinitas soluciones.'
          : 'La ecuación no tiene solución (contradicción).';
      return {
        recognized: true,
        expression: expr,
        topic: 'ecuacion',
        exactFraction: null,
        mixedNumber: null,
        decimalValue: msg,
        steps: [msg],
        formattedSummary: msg,
      };
    }

    const xSol = divR(rhs, coefX);
    const fracStr = formatRational(xSol);
    const decStr = formatNumberClean(rationalToNumber(xSol));
    const steps = [
      `Agrupando términos con x: (${formatRational(coefX)})x = ${formatRational(rhs)}`,
      `Despejando x: x = ${formatRational(rhs)} ÷ ${formatRational(coefX)} = ${fracStr}${xSol.d > 1n ? ` (≈ ${decStr})` : ''}`,
    ];

    return {
      recognized: true,
      expression: expr,
      topic: 'ecuacion',
      exactFraction: fracStr,
      mixedNumber: formatMixed(xSol),
      decimalValue: decStr,
      steps,
      formattedSummary: `x = ${fracStr}${xSol.d > 1n ? ` (decimal: ${decStr})` : ''}`,
    };
  } catch {
    return null;
  }
}

// --- Public Entry Point ---

export function solveMathQuery(rawInput: string): MathSolution | null {
  const { expr, useDegrees } = preprocessNaturalMath(rawInput);
  if (!expr) return null;

  // Quick relevance guard: must look like a mathematical expression or equation
  const hasDigit = /\d/.test(expr);
  const hasMathSyntax = /[+\-*/^=]|sqrt|cbrt|sin|sen|cos|tan|log|ln|abs|pi\b/i.test(expr);
  if (!hasDigit && !hasMathSyntax) {
    return null;
  }

  // Try linear equation first if '=' is present
  if (expr.includes('=')) {
    const eqSol = trySolveLinearEquation(expr);
    if (eqSol) return eqSol;
    return null;
  }

  // Guard against normal prose sentences containing a stray number (e.g. "Tengo 2 preguntas")
  const leftoverWords = expr
    .replace(/\b(sqrt|cbrt|raiz|sin|sen|cos|tan|log|log10|ln|abs|round|floor|ceil|pi|e|mod)\b/gi, '')
    .match(/[a-zA-ZáéíóúñÁÉÍÓÚÑ]{2,}/g);
  if (leftoverWords && leftoverWords.length > 0) {
    return null;
  }

  try {
    const tokens = tokenize(expr);
    const evaluator = new ExpressionEvaluator(tokens, useDegrees);
    const { value, steps } = evaluator.evaluate();

    const exactFraction = value.exact ? formatRational(value.exact) : null;
    const mixedNumber = value.exact ? formatMixed(value.exact) : null;
    const decimalValue = formatNumberClean(value.approx);

    let topic: MathTopic = 'aritmetica';
    if (/%/.test(rawInput)) topic = 'porcentajes';
    else if (evaluator.hasRootOrPower) topic = 'raices_potencias';
    else if (evaluator.hasFraction || (value.exact && value.exact.d > 1n)) topic = 'fracciones';
    else if (evaluator.hasFunction) topic = 'funciones';

    let formattedSummary = decimalValue;
    if (exactFraction && value.exact && value.exact.d > 1n) {
      formattedSummary = mixedNumber
        ? `${exactFraction} (mixto: ${mixedNumber}, decimal: ${decimalValue})`
        : `${exactFraction} (decimal: ${decimalValue})`;
    }

    return {
      recognized: true,
      expression: expr,
      topic,
      exactFraction,
      mixedNumber,
      decimalValue,
      steps: steps.length > 0 ? steps : [`${expr} = ${formattedSummary}`],
      formattedSummary,
    };
  } catch (err) {
    // Only report explicit math error if user clearly entered a math formula (e.g. 5/0, sqrt(-4))
    if (/[+\-*/^]|sqrt|cbrt/.test(expr)) {
      const msg = err instanceof Error ? err.message : 'Expresión matemática inválida.';
      return {
        recognized: true,
        expression: expr,
        topic: 'aritmetica',
        exactFraction: null,
        mixedNumber: null,
        decimalValue: msg,
        steps: [msg],
        formattedSummary: msg,
      };
    }
    return null;
  }
}
