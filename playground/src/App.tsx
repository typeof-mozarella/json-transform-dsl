import { useMemo, useState } from 'react';
import { evaluate, formatError } from '../../src/index.js';

const EXAMPLE_PROGRAM = `.orders
  | filter(o => o.status == "paid")
  | map(o => {id: o.id, total: o.items | map(i => i.qty * i.price) | sum})`;

const EXAMPLE_INPUT = JSON.stringify(
  {
    orders: [
      { id: 'A-1', status: 'paid', items: [{ qty: 2, price: 9.5 }] },
      { id: 'A-2', status: 'draft', items: [{ qty: 1, price: 120 }] },
      {
        id: 'A-3',
        status: 'paid',
        items: [
          { qty: 3, price: 4 },
          { qty: 1, price: 30 },
        ],
      },
    ],
  },
  null,
  2,
);

function run(program: string, inputText: string): { ok: boolean; text: string } {
  let input: unknown;
  try {
    input = JSON.parse(inputText);
  } catch (e) {
    return { ok: false, text: `input is not valid JSON: ${(e as Error).message}` };
  }
  try {
    return { ok: true, text: JSON.stringify(evaluate(program, input), null, 2) };
  } catch (e) {
    return { ok: false, text: formatError(program, e) };
  }
}

export function App() {
  const [program, setProgram] = useState(EXAMPLE_PROGRAM);
  const [input, setInput] = useState(EXAMPLE_INPUT);
  const result = useMemo(() => run(program, input), [program, input]);

  return (
    <main>
      <h1>json-transform-dsl</h1>
      <textarea value={program} onChange={(e) => setProgram(e.target.value)} rows={8} cols={80} />
      <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={16} cols={80} />
      <pre className={result.ok ? 'ok' : 'error'}>{result.text}</pre>
    </main>
  );
}
