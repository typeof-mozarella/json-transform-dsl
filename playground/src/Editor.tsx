import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef, type MutableRefObject } from 'react';

interface Props {
  value: string;
  onChange: (value: string) => void;
  label: string;
  extensions?: Extension[];
  // gives the parent access to the view, e.g. to force a re-lint
  viewRef?: MutableRefObject<EditorView | null>;
}

export function Editor({ value, onChange, label, extensions = [], viewRef }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // the view is created once, so it reads the latest callback through a ref
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
          }),
          ...extensions,
        ],
      }),
    });
    view.current = v;
    if (viewRef) viewRef.current = v;
    return () => {
      v.destroy();
      if (viewRef) viewRef.current = null;
    };
    // value and extensions are only read on mount; later values come in below
  }, []);

  // changes from outside the editor
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div className="editor" ref={host} />;
}
