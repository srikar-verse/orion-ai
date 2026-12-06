export interface LanguageSpec {
  id: string;
  label: string;
  monaco: string;
  shortTag: string;
  colorClass: string;
  assistantLabel: string;
  previewable?: boolean;
  compiled?: boolean;
}

const SPECS_BY_ID: Record<string, LanguageSpec> = {
  html: { id: "html", label: "HTML", monaco: "html", shortTag: "HTML", colorClass: "text-orange-400", assistantLabel: "HTML", previewable: true },
  css: { id: "css", label: "CSS", monaco: "css", shortTag: "CSS", colorClass: "text-sky-400", assistantLabel: "CSS", previewable: true },
  javascript: { id: "javascript", label: "JavaScript", monaco: "javascript", shortTag: "JS", colorClass: "text-yellow-400", assistantLabel: "JavaScript" },
  jsx: { id: "jsx", label: "JSX", monaco: "javascript", shortTag: "JSX", colorClass: "text-cyan-400", assistantLabel: "JavaScript" },
  typescript: { id: "typescript", label: "TypeScript", monaco: "typescript", shortTag: "TS", colorClass: "text-blue-400", assistantLabel: "TypeScript", compiled: true },
  tsx: { id: "tsx", label: "TSX", monaco: "typescript", shortTag: "TSX", colorClass: "text-blue-400", assistantLabel: "TypeScript", compiled: true },
  json: { id: "json", label: "JSON", monaco: "json", shortTag: "JSON", colorClass: "text-amber-300", assistantLabel: "JSON" },
  python: { id: "python", label: "Python", monaco: "python", shortTag: "PY", colorClass: "text-emerald-400", assistantLabel: "Python" },
  c: { id: "c", label: "C", monaco: "c", shortTag: "C", colorClass: "text-indigo-300", assistantLabel: "C", compiled: true },
  cpp: { id: "cpp", label: "C++", monaco: "cpp", shortTag: "C++", colorClass: "text-indigo-400", assistantLabel: "C++", compiled: true },
  java: { id: "java", label: "Java", monaco: "java", shortTag: "JAVA", colorClass: "text-rose-400", assistantLabel: "Java", compiled: true },
  csharp: { id: "csharp", label: "C#", monaco: "csharp", shortTag: "C#", colorClass: "text-violet-400", assistantLabel: "C#", compiled: true },
  go: { id: "go", label: "Go", monaco: "go", shortTag: "GO", colorClass: "text-cyan-300", assistantLabel: "Go", compiled: true },
  rust: { id: "rust", label: "Rust", monaco: "rust", shortTag: "RS", colorClass: "text-orange-300", assistantLabel: "Rust", compiled: true },
  php: { id: "php", label: "PHP", monaco: "php", shortTag: "PHP", colorClass: "text-purple-400", assistantLabel: "PHP" },
  ruby: { id: "ruby", label: "Ruby", monaco: "ruby", shortTag: "RB", colorClass: "text-red-400", assistantLabel: "Ruby" },
  sql: { id: "sql", label: "SQL", monaco: "sql", shortTag: "SQL", colorClass: "text-teal-400", assistantLabel: "SQL" },
  markdown: { id: "markdown", label: "Markdown", monaco: "markdown", shortTag: "MD", colorClass: "text-zinc-300", assistantLabel: "Markdown" },
  yaml: { id: "yaml", label: "YAML", monaco: "yaml", shortTag: "YML", colorClass: "text-pink-300", assistantLabel: "JSON" },
  shell: { id: "shell", label: "Shell", monaco: "shell", shortTag: "SH", colorClass: "text-lime-400", assistantLabel: "Python" },
  dockerfile: { id: "dockerfile", label: "Dockerfile", monaco: "dockerfile", shortTag: "DKR", colorClass: "text-sky-300", assistantLabel: "Python" },
  plaintext: { id: "plaintext", label: "Plain Text", monaco: "plaintext", shortTag: "TXT", colorClass: "text-zinc-400", assistantLabel: "Python" },
};

const EXT_TO_ID: Record<string, string> = {
  ".html": "html",
  ".htm": "html",
  ".css": "css",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "jsx",
  ".ts": "typescript",
  ".tsx": "tsx",
  ".json": "json",
  ".py": "python",
  ".pyw": "python",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".cxx": "cpp",
  ".hpp": "cpp",
  ".java": "java",
  ".cs": "csharp",
  ".go": "go",
  ".rs": "rust",
  ".php": "php",
  ".rb": "ruby",
  ".sql": "sql",
  ".md": "markdown",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".sh": "shell",
  ".bash": "shell",
};

export const ALL_LANGUAGE_SPECS: LanguageSpec[] = [
  SPECS_BY_ID.python,
  SPECS_BY_ID.javascript,
  SPECS_BY_ID.typescript,
  SPECS_BY_ID.html,
  SPECS_BY_ID.css,
  SPECS_BY_ID.jsx,
  SPECS_BY_ID.tsx,
  SPECS_BY_ID.json,
  SPECS_BY_ID.c,
  SPECS_BY_ID.cpp,
  SPECS_BY_ID.java,
  SPECS_BY_ID.csharp,
  SPECS_BY_ID.go,
  SPECS_BY_ID.rust,
  SPECS_BY_ID.php,
  SPECS_BY_ID.ruby,
  SPECS_BY_ID.sql,
  SPECS_BY_ID.markdown,
  SPECS_BY_ID.yaml,
  SPECS_BY_ID.shell,
  SPECS_BY_ID.plaintext,
];

export function getLanguageSpecById(id: string): LanguageSpec {
  return SPECS_BY_ID[id.toLowerCase()] || SPECS_BY_ID.plaintext;
}

export function detectLanguageFromContent(content: string): LanguageSpec | null {
  const sample = (content || "").trim();
  if (!sample) return null;

  const first = sample.split("\n")[0].toLowerCase();
  if (first.startsWith("#!")) {
    if (first.includes("python")) return SPECS_BY_ID.python;
    if (first.includes("node")) return SPECS_BY_ID.javascript;
    if (first.includes("php")) return SPECS_BY_ID.php;
    if (first.includes("ruby")) return SPECS_BY_ID.ruby;
    if (first.includes("bash") || first.includes("/sh")) return SPECS_BY_ID.shell;
  }

  if ((sample.startsWith("{") && sample.endsWith("}")) || (sample.startsWith("[") && sample.endsWith("]"))) {
    try {
      JSON.parse(sample);
      return SPECS_BY_ID.json;
    } catch {}
  }

  if (/<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]/i.test(sample)) return SPECS_BY_ID.html;
  if (sample.includes("<?php")) return SPECS_BY_ID.php;
  if (/\bfn\s+main\s*\(|\bprintln!\s*\(/.test(sample)) return SPECS_BY_ID.rust;
  if (/^package\s+\w+/m.test(sample) && /\bfunc\s+main\s*\(|\bfmt\.\w+/.test(sample)) return SPECS_BY_ID.go;
  if (/\bpublic\s+class\s+\w+|System\.out\.println/.test(sample)) return SPECS_BY_ID.java;
  if (/\busing\s+System\s*;|Console\.WriteLine/.test(sample)) return SPECS_BY_ID.csharp;
  if (/#include\s*<(iostream|vector|string)>|std::cout|using\s+namespace\s+std/.test(sample)) return SPECS_BY_ID.cpp;
  if (/#include\s*<stdio\.h>|\bprintf\s*\(/.test(sample)) return SPECS_BY_ID.c;
  if (/^\s*(SELECT|CREATE\s+TABLE|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/im.test(sample)) return SPECS_BY_ID.sql;
  if (/^\s*def\s+\w+\s*\(.*\)\s*:|if\s+__name__\s*==\s*['"]__main__['"]/m.test(sample)) return SPECS_BY_ID.python;
  if (/\b(interface|type)\s+\w+\s*[={]|:\s*(string|number|boolean)\b/.test(sample)) return SPECS_BY_ID.typescript;
  if (/\b(console\.log|module\.exports|document\.querySelector|const\s+\w+\s*=)/.test(sample)) return SPECS_BY_ID.javascript;
  if (/^[.#@]?[a-zA-Z0-9_-]+\s*\{[^}]*:[^}]*\}/m.test(sample)) return SPECS_BY_ID.css;
  return null;
}

export function detectFileLanguage(filePath: string, content?: string): LanguageSpec {
  const base = (filePath || "").split("/").pop()?.toLowerCase() || "";
  if (base === "dockerfile") return SPECS_BY_ID.dockerfile;
  if (base === "makefile" || base === ".gitignore" || base.startsWith(".env")) return SPECS_BY_ID.plaintext;

  const dotIdx = base.lastIndexOf(".");
  if (dotIdx >= 0) {
    const ext = base.slice(dotIdx);
    const id = EXT_TO_ID[ext];
    if (id && SPECS_BY_ID[id]) return SPECS_BY_ID[id];
  }

  if (content) {
    const byContent = detectLanguageFromContent(content);
    if (byContent) return byContent;
  }

  return SPECS_BY_ID.plaintext;
}
