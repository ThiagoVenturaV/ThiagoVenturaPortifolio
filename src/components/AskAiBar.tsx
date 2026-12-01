import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { LuAudioLines, LuMic, LuSquare, LuVolumeX } from 'react-icons/lu';
import { ChatVoice, idleVoice } from '../lib/chatVoice';
import type { VoiceState } from '../lib/chatVoice';
import AssistantMarkdown from './AssistantMarkdown';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const quickPrompts = [
  'Me passa suas redes de contato.',
  'Qual stack você usa hoje?',
  'Como você trabalha em um novo projeto?',
];

const liveStatus: Record<VoiceState['phase'], string> = {
  idle: 'Microfone desligado',
  starting: 'Abrindo o microfone…',
  listening: 'Ouvindo você',
  thinking: 'Preparando a resposta…',
  speaking: 'Respondendo em voz alta',
};

async function parseApiPayload(response: Response): Promise<Record<string, unknown>> {
  const rawText = await response.text();
  if (!rawText) return {};
  try {
    return JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    if (response.status === 404 || rawText.toLowerCase().includes('not found')) {
      throw new Error('O chat está indisponível no momento. Tente novamente em instantes.');
    }
    throw new Error('Resposta inválida do chat.');
  }
}

export default function AskAiBar() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  const [voiceState, setVoiceState] = useState(idleVoice);
  const logRef = useRef<HTMLDivElement>(null);
  const liveButtonRef = useRef<HTMLButtonElement>(null);
  const historyRef = useRef<ChatMessage[]>([]);
  const pendingRef = useRef<AbortController | null>(null);
  const voiceRef = useRef<ChatVoice | null>(null);
  const isLive = voiceState.mode === 'live';
  const isDictating = voiceState.mode === 'dictation';
  const error = voiceState.error || errorText;

  useEffect(() => {
    const element = logRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, isSending]);

  useEffect(() => {
    document.body.classList.toggle('chat-focus-active', isExpanded);
    return () => document.body.classList.remove('chat-focus-active');
  }, [isExpanded]);

  const sendMessage = useCallback(async (rawMessage: string, source: 'text' | 'voice' = 'text') => {
    const message = rawMessage.trim();
    if (!message || pendingRef.current) return;

    const request = new AbortController();
    pendingRef.current = request;
    const history = historyRef.current.slice(-8);
    const appendMessage = (next: ChatMessage) => {
      historyRef.current = [...historyRef.current, next];
      setMessages(historyRef.current);
    };

    setIsExpanded(true);
    if (source === 'text') setInputValue('');
    setErrorText('');
    appendMessage({ role: 'user', content: message });
    setIsSending(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        signal: request.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history }),
      });

      const payload = await parseApiPayload(response);
      if (!response.ok) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Falha ao falar com a IA.');
      }

      const answer = typeof payload?.answer === 'string' && payload.answer.trim()
        ? payload.answer.trim()
        : 'Não consegui montar uma resposta agora. Tente novamente em alguns segundos.';
      if (request.signal.aborted) return;
      appendMessage({ role: 'assistant', content: answer });
      return answer;
    } catch (error) {
      if (request.signal.aborted) return;
      const contacts =
        'Não consegui responder agora. Se preferir, fale comigo pelas redes: [LinkedIn](https://linkedin.com/in/thiago-ventura-velez/), [Instagram](https://instagram.com/th.dev1/), [GitHub](https://github.com/thiagoventurav) ou [YouTube](https://www.youtube.com/@ThVenturaDev).';
      setErrorText(error instanceof Error ? error.message : 'Erro inesperado ao consultar a IA.');
      appendMessage({ role: 'assistant', content: contacts });
    } finally {
      if (pendingRef.current === request) {
        pendingRef.current = null;
        setIsSending(false);
      }
    }
  }, []);

  useEffect(() => {
    const voice = new ChatVoice(window, {
      onState: setVoiceState,
      onDraft: setInputValue,
      onTurn: (text) => sendMessage(text, 'voice'),
    });
    voiceRef.current = voice;
    const stopWhenHidden = () => {
      if (document.hidden) voice.stop();
    };

    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      voice.stop('', false);
      voiceRef.current = null;
      pendingRef.current?.abort();
      pendingRef.current = null;
    };
  }, [sendMessage]);

  function sendText(text: string) {
    if (!text.trim()) return;
    voiceRef.current?.stop();
    void sendMessage(text);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendText(inputValue);
  }

  return (
    <div
      className={'ask-ai-shell' + (isExpanded ? ' ask-ai-shell-expanded' : '')}
      aria-label="Assistente virtual do Thiago Ventura"
    >
      <div className="ask-ai-header">
        <p>Pergunte sobre carreira, projetos ou stack.</p>
        <button
          ref={liveButtonRef}
          type="button"
          className={'ask-ai-live-btn' + (isLive ? ' is-live' : '')}
          aria-pressed={isLive}
          disabled={isSending && !isLive}
          onClick={() => {
            setErrorText('');
            voiceRef.current?.toggleLive();
            setIsExpanded(true);
          }}
        >
          {isLive ? <LuSquare aria-hidden="true" /> : <LuAudioLines aria-hidden="true" />}
          {isLive ? 'Encerrar voz' : 'Voz ao vivo'}
        </button>
      </div>

      <div
        className="ask-ai-log"
        ref={logRef}
        role="log"
        aria-label="Conversa com o assistente"
        aria-live={isLive ? 'off' : 'polite'}
        aria-relevant="additions"
        data-lenis-prevent
      >
        {messages.slice(-6).map((message, index) => (
          <div key={messages.length - Math.min(messages.length, 6) + index} className={'ask-ai-row ' + message.role}>
            <div className="ask-ai-bubble">
              {message.role === 'assistant'
                ? <AssistantMarkdown>{message.content}</AssistantMarkdown>
                : message.content}
            </div>
          </div>
        ))}
        {isSending && !isLive && (
          <div className="ask-ai-row assistant">
            <div className="ask-ai-bubble">Pensando…</div>
          </div>
        )}
      </div>

      {error && <p className="ask-ai-error" role="alert">{error}</p>}

      {isLive ? (
        <div className="ask-ai-live" data-phase={voiceState.phase}>
          <div className="ask-ai-live-state">
            <LuAudioLines aria-hidden="true" className="ask-ai-live-wave" />
            <div>
              <p role="status">{liveStatus[voiceState.phase]}</p>
              {voiceState.transcript && <p className="ask-ai-live-transcript">{voiceState.transcript}</p>}
            </div>
          </div>
          {voiceState.phase === 'speaking' && (
            <button
              type="button"
              className="ask-ai-quiet-btn"
              onClick={() => {
                voiceRef.current?.skipAnswer();
                liveButtonRef.current?.focus();
              }}
            >
              <LuVolumeX aria-hidden="true" /> Silenciar
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="ask-ai-quick-list">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="ask-ai-quick-btn"
                onClick={() => sendText(prompt)}
                disabled={isSending}
              >
                {prompt}
              </button>
            ))}
          </div>
          <form className="ask-ai-form" onSubmit={handleSubmit}>
            <button
              type="button"
              className={'ask-ai-mic-btn' + (isDictating ? ' is-listening' : '')}
              onClick={() => {
                setErrorText('');
                voiceRef.current?.toggleDictation(inputValue);
                setIsExpanded(true);
              }}
              aria-label={isDictating ? 'Parar ditado' : 'Ditar mensagem'}
              aria-pressed={isDictating}
              title={isDictating ? 'Parar ditado' : 'Ditar para o campo de texto'}
              disabled={isSending}
            >
              <LuMic aria-hidden="true" />
            </button>
            <input
              type="text"
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              onFocus={() => setIsExpanded(true)}
              placeholder="Pergunte qualquer coisa..."
              aria-label="Sua pergunta para o assistente"
              className="ask-ai-input"
              disabled={isSending}
              maxLength={500}
            />
            <button type="submit" className="ask-ai-submit" disabled={isSending || !inputValue.trim()}>
              {isSending ? 'Enviando…' : 'Perguntar'}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
