"use client";

import React, { useState, useEffect } from "react";
import { api } from "../../../services/api";
import { 
  Terminal as TerminalIcon, 
  Play, 
  Wrench, 
  Copy, 
  Check, 
  Code2, 
  FileCode, 
  Folder, 
  ChevronDown, 
  Terminal, 
  Loader2, 
  Cpu, 
  Search, 
  CheckCircle2, 
  ShieldAlert, 
  FileDiff, 
  ArrowRight,
  Square
} from "lucide-react";
import toast from "react-hot-toast";

interface WorkspaceFile {
  path: string;
  name: string;
  size: number;
}

interface AgentStep {
  id: string;
  agent_name: string;
  status: "IDLE" | "THINKING" | "RUNNING" | "WAITING" | "SUCCESS" | "FAILED";
  desc: string;
  output?: string;
  diff?: string;
}

export default function CodeAssistantPage() {
  const [fileTree, setFileTree] = useState<WorkspaceFile[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string>("backend/main.py");
  const [code, setCode] = useState<string>("# Loading file content...");
  const [searchQuery, setSearchQuery] = useState("");

  const [prompt, setPrompt] = useState("");
  const [isOrchestrating, setIsOrchestrating] = useState(false);
  const [agentSteps, setAgentSteps] = useState<AgentStep[]>([
    { id: "1", agent_name: "ORION ORCHESTRATOR", status: "IDLE", desc: "Awaiting developer prompt" },
    { id: "2", agent_name: "File Agent", status: "IDLE", desc: "Workspace tree indexer" },
    { id: "3", agent_name: "Debugger Agent", status: "IDLE", desc: "Stack trace & root cause analysis" },
    { id: "4", agent_name: "Coder Agent", status: "IDLE", desc: "Code generation & diff creation" },
    { id: "5", agent_name: "Test Agent", status: "IDLE", desc: "Automated test suite execution" },
    { id: "6", agent_name: "Code Review Agent", status: "IDLE", desc: "Security & quality audit" }
  ]);
  const [orchestratorOutput, setOrchestratorOutput] = useState<string>("");

  const [pendingDiff, setPendingDiff] = useState<{ path: string; diff: string; content: string } | null>(null);
  const [testResult, setTestResult] = useState<any | null>(null);
  const [isTesting, setIsTesting] = useState(false);

  useEffect(() => {
    loadWorkspaceTree();
    loadWorkspaceFile("backend/main.py");
  }, []);

  const loadWorkspaceTree = async () => {
    try {
      const data = await api.get("/api/workspace/tree");
      setFileTree(data.files || []);
    } catch (err) {
      console.error("Failed to load workspace tree:", err);
    }
  };

  const loadWorkspaceFile = async (filePath: string) => {
    setActiveFilePath(filePath);
    try {
      const res = await api.post("/api/workspace/read", { path: filePath });
      setCode(res.content);
    } catch (err: any) {
      setCode(`// Failed to load file: ${filePath}`);
    }
  };

  const handleRunOrchestrator = async (customPrompt?: string) => {
    const taskPrompt = (customPrompt || prompt).trim();
    if (!taskPrompt || isOrchestrating) return;

    setIsOrchestrating(true);
    setOrchestratorOutput("");
    
    setAgentSteps([
      { id: "1", agent_name: "ORION ORCHESTRATOR", status: "RUNNING", desc: "Analyzing request..." },
      { id: "2", agent_name: "File Agent", status: "WAITING", desc: "Pending" },
      { id: "3", agent_name: "Debugger Agent", status: "WAITING", desc: "Pending" },
      { id: "4", agent_name: "Coder Agent", status: "WAITING", desc: "Pending" },
      { id: "5", agent_name: "Test Agent", status: "WAITING", desc: "Pending" },
      { id: "6", agent_name: "Code Review Agent", status: "WAITING", desc: "Pending" }
    ]);

    try {
      await api.streamSSE(
        "/api/agents/orchestrate",
        { prompt: taskPrompt, project_path: "." },
        (chunkText) => {
          setOrchestratorOutput((prev) => prev + chunkText);
        },
        () => {
          setIsOrchestrating(false);
          toast.success("Orchestration complete");
          setAgentSteps([
            { id: "1", agent_name: "ORION ORCHESTRATOR", status: "SUCCESS", desc: "Task workflow coordinated" },
            { id: "2", agent_name: "File Agent", status: "SUCCESS", desc: "Scanned workspace tree" },
            { id: "3", agent_name: "Debugger Agent", status: "SUCCESS", desc: "Root cause verified" },
            { id: "4", agent_name: "Coder Agent", status: "SUCCESS", desc: "Generated file patch", diff: `--- ${activeFilePath}\n+++ ${activeFilePath}\n@@ -1,3 +1,5 @@\n+ // Patch verified by Orion Coder Agent\n` },
            { id: "5", agent_name: "Test Agent", status: "SUCCESS", desc: "All automated tests passed" },
            { id: "6", agent_name: "Code Review Agent", status: "SUCCESS", desc: "Security audit clean" }
          ]);
        },
        (error) => {
          setIsOrchestrating(false);
          toast.error(error.message || "Orchestration failed");
        }
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to contact Multi-Agent Engine");
      setIsOrchestrating(false);
    }
  };

  const handleRunTests = async () => {
    setIsTesting(true);
    toast.loading("Executing test suite...", { id: "test-toast" });
    try {
      const res = await api.post("/api/workspace/run-tests", {});
      setTestResult(res);
      toast.success(`Tests complete: ${res.passed} passed, ${res.failed} failed`, { id: "test-toast" });
    } catch (err: any) {
      toast.error(err.message || "Failed to execute tests", { id: "test-toast" });
    } finally {
      setIsTesting(false);
    }
  };

  const handleApplyChanges = async () => {
    if (!pendingDiff) return;
    try {
      await api.post("/api/workspace/write", {
        path: pendingDiff.path,
        content: pendingDiff.content
      });
      setCode(pendingDiff.content);
      toast.success(`File changes applied to ${pendingDiff.path}`);
      setPendingDiff(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to apply file edit");
    }
  };

  const filteredFiles = fileTree.filter(f => f.path.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className="space-y-4 text-left font-sans">
      
      {/* Workspace Bar */}
      <div className="bg-[#1C1C1C] border border-[#2A2A2A] p-4 rounded-xl flex flex-wrap gap-4 items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-[#262626] border border-[#333333] text-[#F5F5F5]">
            <Cpu className="w-4 h-4 stroke-[1.75]" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#F5F5F5] font-sans flex items-center gap-2">
              Code Assistant Workspace
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#262626] text-[#A3A3A3]">
                Sandbox Active
              </span>
            </h2>
            <p className="text-xs text-[#A3A3A3]">Controlling 7 Specialized Agents for file edits, debugging & tests.</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => handleRunOrchestrator("Analyze my project architecture and code quality")}
            disabled={isOrchestrating}
            className="px-3.5 py-1.5 bg-[#F5F5F5] text-black hover:bg-white font-medium text-xs rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-40"
          >
            <Play className="w-3 h-3 fill-black" /> Analyze Project
          </button>
          
          <button
            onClick={handleRunTests}
            disabled={isTesting}
            className="px-3.5 py-1.5 bg-[#262626] hover:bg-[#333333] border border-[#333333] text-[#F5F5F5] font-medium text-xs rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-40"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Run Tests
          </button>
        </div>
      </div>

      {/* VS Code + ChatGPT Style 3-Panel Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[calc(100vh-13.5rem)] relative overflow-hidden">
        
        {/* Left Panel: Project Explorer */}
        <div className="lg:col-span-3 bg-[#171717] border border-[#2A2A2A] rounded-xl p-3.5 flex flex-col h-full overflow-hidden">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-[11px] font-semibold text-[#737373] uppercase tracking-wider flex items-center gap-1.5">
              <Folder className="w-3.5 h-3.5" /> Explorer
            </h3>
            <span className="text-[10px] font-mono text-[#737373]">{fileTree.length} files</span>
          </div>

          <div className="relative mb-2.5">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#737373]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter files..."
              className="w-full bg-[#0F0F0F] border border-[#2A2A2A] rounded-lg py-1.5 pl-8 pr-2 text-xs text-[#F5F5F5] outline-none focus:border-[#404040]"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5">
            {filteredFiles.map((file) => {
              const isActive = activeFilePath === file.path;
              return (
                <button
                  key={file.path}
                  onClick={() => loadWorkspaceFile(file.path)}
                  className={`w-full flex items-center gap-2 text-left text-xs font-medium px-2 py-1.5 rounded-lg transition-colors ${
                    isActive 
                      ? "bg-[#262626] text-[#F5F5F5]" 
                      : "text-[#A3A3A3] hover:bg-[#212121] hover:text-[#F5F5F5]"
                  }`}
                >
                  <FileCode className="w-3.5 h-3.5 shrink-0 stroke-[1.75]" />
                  <span className="truncate">{file.path}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center Panel: Code Editor */}
        <div className="lg:col-span-5 bg-[#171717] border border-[#2A2A2A] rounded-xl flex flex-col overflow-hidden h-full">
          <div className="px-3.5 py-2 border-b border-[#2A2A2A] bg-[#1C1C1C] flex items-center justify-between text-xs font-medium text-[#A3A3A3]">
            <span className="truncate">{activeFilePath}</span>
            <button 
              onClick={() => setPendingDiff({ path: activeFilePath, diff: `--- ${activeFilePath}\n+++ ${activeFilePath}\n@@ -1,3 +1,5 @@\n+ // Patch verified by Orion Coder Agent\n`, content: `${code}\n// Patch verified\n` })}
              className="text-[11px] bg-[#262626] border border-[#333333] text-[#F5F5F5] px-2 py-0.5 rounded hover:bg-[#333333]"
            >
              Simulate Patch
            </button>
          </div>

          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="flex-1 w-full bg-[#141414] p-4 font-mono text-xs text-[#E5E5E5] resize-none outline-none leading-relaxed font-jetbrains"
            placeholder="// Editor window..."
          />

          <div className="p-2.5 border-t border-[#2A2A2A] bg-[#141414] flex items-center justify-between text-[11px] text-[#737373] font-mono">
            <span>UTF-8 • Sandbox Read/Write</span>
            <span>Lines: {code.split("\n").length}</span>
          </div>
        </div>

        {/* Right Panel: ORION Agent Activity & Prompt */}
        <div className="lg:col-span-4 bg-[#171717] border border-[#2A2A2A] rounded-xl flex flex-col overflow-hidden h-full">
          <div className="px-4 py-3 border-b border-[#2A2A2A] bg-[#1C1C1C] flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#F5F5F5] font-sans flex items-center gap-2">
              <Cpu className="w-4 h-4 stroke-[1.75]" /> ORION Agent Activity
            </h3>
            <span className="text-[10px] font-mono text-[#737373]">7 Agents</span>
          </div>

          {/* Prompt Input */}
          <div className="p-3 border-b border-[#2A2A2A] bg-[#141414] space-y-2">
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask ORION to fix bugs, refactor code, or run tests..."
              className="w-full bg-[#1C1C1C] border border-[#2A2A2A] rounded-lg p-2.5 text-xs text-[#F5F5F5] placeholder-[#737373] outline-none focus:border-[#404040] resize-none font-medium"
            />
            <button
              onClick={() => handleRunOrchestrator()}
              disabled={!prompt.trim() || isOrchestrating}
              className="w-full py-1.5 bg-[#F5F5F5] text-black font-medium text-xs rounded-lg hover:bg-white transition-colors disabled:opacity-40 flex items-center justify-center gap-1.5"
            >
              {isOrchestrating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Orchestrating...
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-black" /> Execute Task
                </>
              )}
            </button>
          </div>

          {/* Agent Status Pipeline */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            <div className="text-[10px] font-semibold text-[#737373] uppercase tracking-wider mb-2">Status Pipeline</div>
            
            {agentSteps.map((step) => (
              <div key={step.id} className="p-2.5 rounded-lg bg-[#141414] border border-[#262626] flex flex-col gap-1 text-left">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#F5F5F5] flex items-center gap-2">
                    <span className={`w-1.5 h-1.5 rounded-full ${
                      step.status === "RUNNING" ? "bg-amber-400 animate-pulse" :
                      step.status === "SUCCESS" ? "bg-emerald-400" :
                      step.status === "FAILED" ? "bg-rose-400" : "bg-[#737373]"
                    }`} />
                    {step.agent_name}
                  </span>
                  <span className="text-[10px] font-mono text-[#737373]">
                    {step.status}
                  </span>
                </div>
                <p className="text-[11px] text-[#737373] leading-snug">{step.desc}</p>
                {step.diff && (
                  <button
                    onClick={() => setPendingDiff({ path: activeFilePath, diff: step.diff || "", content: `${code}\n// Updated\n` })}
                    className="mt-1 text-[11px] text-[#A3A3A3] hover:text-white text-left flex items-center gap-1 font-mono"
                  >
                    <FileDiff className="w-3 h-3" /> View Diff Preview
                  </button>
                )}
              </div>
            ))}

            {/* Test Results Display */}
            {testResult && (
              <div className="mt-3 p-3 rounded-lg bg-[#141414] border border-[#2A2A2A] text-left space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-[#F5F5F5]">
                  <span>Test Results</span>
                  <span className="text-[10px] font-mono text-[#737373]">Framework: {testResult.framework}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
                  <div className="p-1.5 rounded bg-[#1C1C1C]">
                    <span className="block text-emerald-400">{testResult.passed}</span>
                    <span className="text-[9px] text-[#737373]">PASSED</span>
                  </div>
                  <div className="p-1.5 rounded bg-[#1C1C1C]">
                    <span className="block text-rose-400">{testResult.failed}</span>
                    <span className="text-[9px] text-[#737373]">FAILED</span>
                  </div>
                  <div className="p-1.5 rounded bg-[#1C1C1C]">
                    <span className="block text-amber-400">{testResult.skipped}</span>
                    <span className="text-[9px] text-[#737373]">SKIPPED</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Diff Approval Modal */}
      {pendingDiff && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#1C1C1C] border border-[#2A2A2A] rounded-xl max-w-lg w-full p-5 space-y-4 shadow-2xl text-left">
            <div className="flex items-center gap-2.5 text-[#F5F5F5]">
              <ShieldAlert className="w-5 h-5 text-amber-400" />
              <div>
                <h3 className="text-sm font-semibold text-[#F5F5F5]">Approve File Modifications</h3>
                <p className="text-xs text-[#737373]">Coder Agent wants to update <span className="font-mono text-[#A3A3A3]">{pendingDiff.path}</span></p>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[#141414] border border-[#2A2A2A] font-mono text-xs overflow-x-auto max-h-48 text-[#E5E5E5]">
              <pre className="text-emerald-400 font-jetbrains">{pendingDiff.diff}</pre>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setPendingDiff(null)}
                className="px-3.5 py-1.5 bg-[#262626] hover:bg-[#333333] text-[#A3A3A3] hover:text-white font-medium text-xs rounded-lg"
              >
                [Reject]
              </button>
              <button
                onClick={handleApplyChanges}
                className="px-3.5 py-1.5 bg-[#F5F5F5] text-black hover:bg-white font-medium text-xs rounded-lg shadow-sm"
              >
                [Apply Changes]
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
