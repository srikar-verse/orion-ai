"use client";

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import dynamic from "next/dynamic";
import { useTheme } from "../../context/ThemeContext";
import { Loader2 } from "lucide-react";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center bg-[#0b0e14] text-xs text-[var(--text-muted)] gap-2">
      <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
      <span>Loading Orion Code Editor...</span>
    </div>
  ),
});

export interface EditorProblem {
  file?: string;
  line: number;
  column?: number;
  severity: "error" | "warning" | "info";
  message: string;
  source?: string;
}

export interface EditorSelection {
  text: string;
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export interface MonacoCodeEditorHandle {
  jumpTo: (line: number, column?: number) => void;
  insertAtCursor: (text: string) => void;
  openFind: () => void;
  toggleComment: () => void;
}

interface MonacoCodeEditorProps {
  filePath: string;
  value: string;
  language: string;
  problems?: EditorProblem[];
  onChange: (value: string) => void;
  onSave?: () => void;
  onRun?: () => void;
  onBuild?: () => void;
  onCursorChange?: (line: number, column: number) => void;
  onSelectionChange?: (selection: EditorSelection) => void;
}

const MonacoCodeEditor = forwardRef<MonacoCodeEditorHandle, MonacoCodeEditorProps>(
  ({ filePath, value, language, problems = [], onChange, onSave, onRun, onBuild, onCursorChange, onSelectionChange }, ref) => {
    const { theme } = useTheme();
    const editorRef = useRef<any>(null);
    const monacoRef = useRef<any>(null);
    const callbacksRef = useRef({ onSave, onRun, onBuild });
    callbacksRef.current = { onSave, onRun, onBuild };

    useImperativeHandle(ref, () => ({
      jumpTo(line: number, column = 1) {
        const ed = editorRef.current;
        if (!ed) return;
        ed.revealLineInCenter(line);
        ed.setPosition({ lineNumber: line, column });
        ed.focus();
      },
      insertAtCursor(text: string) {
        const ed = editorRef.current;
        const monaco = monacoRef.current;
        if (!ed || !monaco) return;
        const sel = ed.getSelection() || new monaco.Range(1, 1, 1, 1);
        ed.executeEdits("orion-ai-insert", [
          { range: sel, text, forceMoveMarkers: true },
        ]);
        ed.focus();
      },
      openFind() {
        const ed = editorRef.current;
        if (!ed) return;
        ed.focus();
        ed.getAction("actions.find")?.run();
      },
      toggleComment() {
        const ed = editorRef.current;
        if (!ed) return;
        ed.focus();
        ed.getAction("editor.action.commentLine")?.run();
      },
    }));

    // Sync real compiler / static / browser errors into Monaco inline markers
    useEffect(() => {
      const ed = editorRef.current;
      const monaco = monacoRef.current;
      if (!ed || !monaco) return;
      const model = ed.getModel();
      if (!model) return;

      const relevant = problems.filter((p) => !p.file || p.file === filePath);
      const markers = relevant.map((p) => ({
        startLineNumber: Math.max(1, p.line || 1),
        startColumn: Math.max(1, p.column || 1),
        endLineNumber: Math.max(1, p.line || 1),
        endColumn: Math.max(2, (p.column || 1) + 20),
        message: p.source ? `[${p.source}] ${p.message}` : p.message,
        severity:
          p.severity === "warning"
            ? monaco.MarkerSeverity.Warning
            : p.severity === "info"
            ? monaco.MarkerSeverity.Info
            : monaco.MarkerSeverity.Error,
      }));
      monaco.editor.setModelMarkers(model, "orion-diagnostics", markers);
    }, [problems, filePath]);

    const handleMount = (editor: any, monaco: any) => {
      editorRef.current = editor;
      monacoRef.current = monaco;

      monaco.editor.defineTheme("orion-dark", {
        base: "vs-dark",
        inherit: true,
        rules: [],
        colors: {
          "editor.background": "#0b0e14",
          "editorGutter.background": "#0d1117",
          "editorLineNumber.foreground": "#6e7681",
          "editorLineNumber.activeForeground": "#e6edf3",
          "editor.selectionBackground": "#264f78",
          "editor.lineHighlightBackground": "#161b2266",
        },
      });
      monaco.editor.setTheme(theme === "light" ? "vs" : "orion-dark");

      editor.onDidChangeCursorPosition((e: any) => {
        onCursorChange?.(e.position.lineNumber, e.position.column);
      });

      editor.onDidChangeCursorSelection((e: any) => {
        const model = editor.getModel();
        if (!model || !onSelectionChange) return;
        const sel = e.selection;
        const text = model.getValueInRange(sel) || "";
        onSelectionChange({
          text,
          startLineNumber: sel.startLineNumber,
          startColumn: sel.startColumn,
          endLineNumber: sel.endLineNumber,
          endColumn: sel.endColumn,
        });
      });

      // Keyboard shortcuts: Ctrl+S (Save), Ctrl+Enter / F5 (Run), Ctrl+B (Build)
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        callbacksRef.current.onSave?.();
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyR, () => {
        callbacksRef.current.onRun?.();
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyB, () => {
        callbacksRef.current.onBuild?.();
      });
    };

    if (!filePath) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center bg-[#0b0e14] text-xs text-[var(--text-muted)] p-6 text-center">
          <p className="font-medium text-[var(--text-secondary)] mb-1">No file open</p>
          <p>Select a file from Explorer, create a new file, or import a project folder / ZIP.</p>
        </div>
      );
    }

    return (
      <div className="flex-1 min-h-0 overflow-hidden bg-[#0b0e14]">
        <MonacoEditor
          height="100%"
          path={filePath}
          language={language}
          value={value}
          theme={theme === "light" ? "vs" : "orion-dark"}
          onChange={(v) => onChange(v ?? "")}
          onMount={handleMount}
          options={{
            fontSize: 13,
            lineHeight: 21,
            fontFamily: "var(--font-mono), ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            wordWrap: "off",
            tabSize: 4,
            insertSpaces: true,
            autoIndent: "full",
            formatOnPaste: true,
            bracketPairColorization: { enabled: true },
            matchBrackets: "always",
            folding: true,
            automaticLayout: true,
            smoothScrolling: true,
            padding: { top: 10, bottom: 10 },
          }}
        />
      </div>
    );
  }
);

MonacoCodeEditor.displayName = "MonacoCodeEditor";

export default MonacoCodeEditor;
