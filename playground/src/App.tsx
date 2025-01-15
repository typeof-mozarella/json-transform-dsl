import { forceLinting } from '@codemirror/lint';
import type { EditorView } from '@codemirror/view';
import { useEffect, useMemo, useRef, useState } from 'react';
import { check, evaluateWithStats, formatError, showType } from '../../src/index.js';
import { Editor } from './Editor';
import { dslCompletions } from './complete';
import { EXAMPLES } from './examples';
import { dslLanguage, jsonLanguage } from './language';
import { dslLinter, parseSchema } from './lint';
import { HASH_PREFIX, decodeState, encodeState } from './share';
import { useDebounced } from './useDebounced';

const JSON_EXTENSIONS = [jsonLanguage];

interface RunResult {
  ok: boolean;
  text: string;
  fuelUsed?: number;
}

function run(program: string, inputText: string): RunResult {
  let input: unknown;
  try {
    input = JSON.parse(inputText);
  } catch (e) {
    return { ok: false, text: `input is not valid JSON: ${(e as Error).message}` };
  }
  try {
    const { value, fuelUsed } = evaluateWithStats(program, input);
    return { ok: true, text: JSON.stringify(value, null, 2), fuelUsed };
  } catch (e) {
    return { ok: false, text: formatError(program, e) };
  }
}

export function App() {
  const [program, setProgram] = useState(EXAMPLES[0].program);
  const [input, setInput] = useState(EXAMPLES[0].input);
  const [schema, setSchema] = useState(EXAMPLES[0].schema);
  // big inputs make every keystroke re-run everything otherwise
  const debouncedProgram = useDebounced(program, 200);
  const debouncedInput = useDebounced(input, 200);
  const result = useMemo(
    () => run(debouncedProgram, debouncedInput),
    [debouncedProgram, debouncedInput],
  );

  const schemaRef = useRef<unknown>(undefined);
  schemaRef.current = useMemo(() => parseSchema(schema), [schema]);
  const [programExtensions] = useState(() => [
    dslLanguage,
    dslLanguage.data.of({ autocomplete: dslCompletions(() => schemaRef.current) }),
    dslLinter(() => schemaRef.current),
  ]);
  const programView = useRef<EditorView | null>(null);

  // the linter only runs on edits to the program itself
  useEffect(() => {
    if (programView.current) forceLinting(programView.current);
  }, [schema]);
  const [shareNote, setShareNote] = useState('');

  // load a shared link once on startup
  useEffect(() => {
    const { hash } = window.location;
    if (!hash.startsWith(HASH_PREFIX)) return;
    void decodeState(hash.slice(HASH_PREFIX.length)).then((state) => {
      if (!state) {
        setShareNote('could not read the shared link');
        return;
      }
      setProgram(state.program);
      setInput(state.input);
      setSchema(state.schema);
    });
  }, []);

  async function share() {
    const encoded = await encodeState({ program, input, schema });
    const url = `${window.location.origin}${window.location.pathname}${HASH_PREFIX}${encoded}`;
    window.history.replaceState(null, '', url);
    try {
      await navigator.clipboard.writeText(url);
      setShareNote('link copied');
    } catch {
      setShareNote('link is in the address bar');
    }
  }

  const [tab, setTab] = useState<'input' | 'schema'>('input');
  const checked = useMemo(
    () => check(debouncedProgram, schemaRef.current),
    [debouncedProgram, schema],
  );
  const errors = checked.diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = checked.diagnostics.length - errors;

  return (
    <div className="app">
      <header>
        <h1>json-transform-dsl</h1>
        <span className="note">{shareNote}</span>
        <select
          aria-label="examples"
          value=""
          onChange={(e) => {
            const ex = EXAMPLES[Number(e.target.value)];
            if (!ex) return;
            setProgram(ex.program);
            setInput(ex.input);
            setSchema(ex.schema);
            // an old share link in the address bar would bring the previous state back on reload
            window.history.replaceState(null, '', window.location.pathname);
            setShareNote('');
          }}
        >
          <option value="">examples...</option>
          {EXAMPLES.map((ex, i) => (
            <option key={ex.name} value={i}>
              {ex.name}
            </option>
          ))}
        </select>
        <button onClick={() => void share()}>share</button>
      </header>
      <div className="panes">
        <div className="column">
          <section className="pane">
            <div className="pane-title">program</div>
            <Editor
              label="program"
              value={program}
              onChange={setProgram}
              extensions={programExtensions}
              viewRef={programView}
            />
            <div className="status">
              <span className="errors">{errors ? `${errors} error(s) ` : ''}</span>
              <span className="warnings">{warnings ? `${warnings} warning(s) ` : ''}</span>
              {!errors && !warnings ? 'ok ' : ''}- result: {showType(checked.type)}
            </div>
          </section>
          <section className="pane">
            <div className="pane-title">
              output
              {result.fuelUsed !== undefined && (
                <span className="fuel">{result.fuelUsed.toLocaleString('en')} fuel</span>
              )}
            </div>
            <pre className={result.ok ? 'ok' : 'error'}>{result.text}</pre>
          </section>
        </div>
        <section className="pane">
          <div className="pane-title">
            <button
              className={tab === 'input' ? 'tab active' : 'tab'}
              onClick={() => setTab('input')}
            >
              input
            </button>
            <button
              className={tab === 'schema' ? 'tab active' : 'tab'}
              onClick={() => setTab('schema')}
            >
              schema
            </button>
          </div>
          {/* both stay mounted so undo history survives switching tabs */}
          <div className="editor" hidden={tab !== 'input'}>
            <Editor
              label="input JSON"
              value={input}
              onChange={setInput}
              extensions={JSON_EXTENSIONS}
            />
          </div>
          <div className="editor" hidden={tab !== 'schema'}>
            <Editor
              label="input schema"
              value={schema}
              onChange={setSchema}
              extensions={JSON_EXTENSIONS}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
