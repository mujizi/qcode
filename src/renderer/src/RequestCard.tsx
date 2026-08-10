import { AlertTriangle, Check, ExternalLink, ShieldAlert, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { RequestId } from "@shared/types";
import type { PendingRequest } from "./app-model";

interface Props {
  request: PendingRequest;
  onResolve: (id: RequestId, result: unknown) => Promise<void>;
}

type Question = {
  id: string;
  header: string;
  question: string;
  options?: Array<{ label: string; description: string }> | null;
  isOther?: boolean;
  isSecret?: boolean;
};

export function RequestCard({ request, onResolve }: Props) {
  const questions = (request.params.questions as Question[] | undefined) ?? [];
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const isInput = request.method === "item/tool/requestUserInput";
  const isElicitation = request.method === "mcpServer/elicitation/request";
  const isPermission = request.method === "item/permissions/requestApproval";
  const elicitationSchema = request.params.requestedSchema as { properties?: Record<string, { title?: string; description?: string; type?: string }>; required?: string[] } | undefined;
  const elicitationFields = Object.entries(elicitationSchema?.properties ?? {});
  const title = useMemo(() => {
    if (isInput) return "Agent 需要你的输入";
    if (isElicitation) return "MCP 请求确认";
    if (isPermission) return "额外权限请求";
    return request.method.includes("fileChange") ? "文件修改审批" : "命令执行审批";
  }, [isElicitation, isInput, isPermission, request.method]);
  const testId = isInput ? "request-input-card" : isElicitation ? "mcp-elicitation-card" : "approval-card";
  const currentQuestion = questions[currentQuestionIndex];
  const isLastQuestion = currentQuestionIndex === questions.length - 1;

  const isFreeFormOption = (label: string) => /free.?form|other|其他|自由/i.test(label);
  const hasQuestionAnswer = (question: Question) => {
    const answer = answers[question.id]?.trim() ?? "";
    if (!question.options?.length) return answer.length > 0;
    const selectedOption = selectedOptions[question.id];
    return Boolean(selectedOption && (selectedOption !== "__other" || answer));
  };
  const canSubmit = questions.length === 0 || questions.every(hasQuestionAnswer);

  const showNextQuestion = () => {
    setCurrentQuestionIndex((index) => Math.min(index + 1, questions.length - 1));
  };

  const chooseOption = (question: Question, label: string) => {
    const freeForm = isFreeFormOption(label);
    setSelectedOptions((current) => ({ ...current, [question.id]: freeForm ? "__other" : label }));
    setAnswers((current) => ({ ...current, [question.id]: freeForm ? "" : label }));
    if (!freeForm && !isLastQuestion) showNextQuestion();
  };

  const accept = async () => {
    if (isInput) {
      const payload = Object.fromEntries(questions.map((question) => [question.id, { answers: [answers[question.id] ?? ""] }]));
      await onResolve(request.id, { answers: payload });
      return;
    }
    if (isElicitation) {
      const content = request.params.mode === "url" ? null : Object.fromEntries(elicitationFields.map(([name, schema]) => {
        const value = answers[name] ?? "";
        if (schema.type === "number" || schema.type === "integer") return [name, Number(value)];
        if (schema.type === "boolean") return [name, value === "true"];
        return [name, value];
      }));
      await onResolve(request.id, { action: "accept", content, _meta: null });
      return;
    }
    if (isPermission) {
      await onResolve(request.id, { permissions: request.params.permissions ?? {}, scope: "turn" });
      return;
    }
    await onResolve(request.id, { decision: "accept" });
  };

  const decline = async () => {
    if (isInput) {
      const payload = Object.fromEntries(questions.map((question) => [question.id, { answers: [] }]));
      await onResolve(request.id, { answers: payload });
    } else if (isElicitation) {
      await onResolve(request.id, { action: "decline", content: null, _meta: null });
    } else if (isPermission) {
      await onResolve(request.id, { permissions: {}, scope: "turn" });
    } else {
      await onResolve(request.id, { decision: "decline" });
    }
  };

  return (
    <section className="request-card" data-testid={testId} data-request-method={request.method}>
      <div className="request-icon">{isInput ? <AlertTriangle size={18} /> : <ShieldAlert size={18} />}</div>
      <div className="request-body">
        <strong>{title}</strong>
        <p>{String(request.params.reason ?? request.params.message ?? request.params.command ?? request.method)}</p>
        {isInput && currentQuestion && (
          <div className="request-question" key={currentQuestion.id}>
            <div className="request-question-meta">
              <span>{currentQuestion.header || `问题 ${currentQuestionIndex + 1}`}</span>
              <span aria-label={`第 ${currentQuestionIndex + 1} 题，共 ${questions.length} 题`}>{currentQuestionIndex + 1} / {questions.length}</span>
            </div>
            <div className="request-question-prompt">{currentQuestion.question}</div>
            {currentQuestion.options?.length ? (
              <>
                <div className="request-options" role="radiogroup" aria-label={currentQuestion.question}>
                  {currentQuestion.options.map((option) => {
                    const value = isFreeFormOption(option.label) ? "__other" : option.label;
                    const selected = selectedOptions[currentQuestion.id] === value;
                    return (
                      <button
                        aria-checked={selected}
                        className={`request-option${selected ? " selected" : ""}`}
                        data-testid="request-input-option"
                        key={option.label}
                        onClick={() => chooseOption(currentQuestion, option.label)}
                        role="radio"
                        type="button"
                      >
                        <span className="request-option-marker" aria-hidden="true">{selected && <Check size={12} />}</span>
                        <span className="request-option-copy">
                          <span>{option.label}</span>
                          {option.description && <small>{option.description}</small>}
                        </span>
                      </button>
                    );
                  })}
                  {currentQuestion.isOther && !currentQuestion.options.some((option) => isFreeFormOption(option.label)) && (
                    <button
                      aria-checked={selectedOptions[currentQuestion.id] === "__other"}
                      className={`request-option${selectedOptions[currentQuestion.id] === "__other" ? " selected" : ""}`}
                      data-testid="request-input-option"
                      onClick={() => chooseOption(currentQuestion, "其他")}
                      role="radio"
                      type="button"
                    >
                      <span className="request-option-marker" aria-hidden="true">{selectedOptions[currentQuestion.id] === "__other" && <Check size={12} />}</span>
                      <span className="request-option-copy"><span>其他</span><small>输入自己的答案</small></span>
                    </button>
                  )}
                </div>
                {selectedOptions[currentQuestion.id] === "__other" && (
                  <input
                    aria-label={`${currentQuestion.question} 自由输入`}
                    autoFocus
                    className="request-freeform-input"
                    placeholder={isLastQuestion ? "输入答案" : "输入答案，按 Enter 继续"}
                    type={currentQuestion.isSecret ? "password" : "text"}
                    value={answers[currentQuestion.id] ?? ""}
                    onChange={(event) => setAnswers((current) => ({ ...current, [currentQuestion.id]: event.target.value }))}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && answers[currentQuestion.id]?.trim() && !isLastQuestion) showNextQuestion();
                    }}
                  />
                )}
              </>
            ) : (
              <input
                aria-label={currentQuestion.question}
                autoFocus
                className="request-freeform-input"
                placeholder={isLastQuestion ? "输入答案" : "输入答案，按 Enter 继续"}
                type={currentQuestion.isSecret ? "password" : "text"}
                value={answers[currentQuestion.id] ?? ""}
                onChange={(event) => setAnswers((current) => ({ ...current, [currentQuestion.id]: event.target.value }))}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && answers[currentQuestion.id]?.trim() && !isLastQuestion) showNextQuestion();
                }}
              />
            )}
          </div>
        )}
        {isElicitation && request.params.mode === "url" && typeof request.params.url === "string" && (
          <button className="secondary-button" onClick={() => void window.desktop.openExternal(String(request.params.url))}><ExternalLink size={14} /> 打开安全链接</button>
        )}
        {isElicitation && elicitationFields.map(([name, schema]) => (
          <label className="question" key={name}>
            <span>{schema.title || name}{elicitationSchema?.required?.includes(name) ? " *" : ""}</span>
            {schema.description && <small>{schema.description}</small>}
            {schema.type === "boolean" ? (
              <select value={answers[name] ?? ""} onChange={(event) => setAnswers({ ...answers, [name]: event.target.value })}><option value="">请选择</option><option value="true">是</option><option value="false">否</option></select>
            ) : (
              <input type={schema.type === "number" || schema.type === "integer" ? "number" : "text"} value={answers[name] ?? ""} onChange={(event) => setAnswers({ ...answers, [name]: event.target.value })} />
            )}
          </label>
        ))}
        <div className="request-actions">
          <button className="secondary-button" onClick={() => void decline()}><X size={14} /> 拒绝</button>
          {(!isInput || isLastQuestion || questions.length === 0) && (
            <button className="primary-button" disabled={isInput && !canSubmit} onClick={() => void accept()}><Check size={14} /> {isInput ? "提交" : "允许"}</button>
          )}
        </div>
      </div>
    </section>
  );
}
