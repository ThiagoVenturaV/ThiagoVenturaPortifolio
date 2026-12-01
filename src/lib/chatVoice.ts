interface RecognitionResult {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}

interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  start(): void;
  abort(): void;
}

type SpeechWindow = {
  isSecureContext: boolean;
  SpeechRecognition?: new () => BrowserRecognition;
  webkitSpeechRecognition?: new () => BrowserRecognition;
  SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
  speechSynthesis?: SpeechSynthesis;
};

export type VoiceState = {
  mode: 'off' | 'dictation' | 'live';
  phase: 'starting' | 'listening' | 'thinking' | 'speaking' | 'idle';
  transcript: string;
  error: string;
};

const SPEECH_ERRORS: Record<string, string> = {
  'not-allowed': 'Microfone bloqueado. Libere a permissão nas configurações do navegador e tente novamente.',
  'service-not-allowed': 'O reconhecimento de voz está bloqueado neste navegador.',
  'audio-capture': 'Nenhum microfone disponível. Confira o dispositivo de entrada.',
  'language-not-supported': 'O serviço de voz deste navegador não oferece português.',
  network: 'O serviço de reconhecimento de voz não respondeu. Tente novamente ou use o chat por texto.',
};

export const idleVoice: VoiceState = { mode: 'off', phase: 'idle', transcript: '', error: '' };

function words(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function isSpeakerEcho(transcript: string, spoken: string, startedAt: number) {
  const heard = words(transcript);
  if (!heard || Date.now() - startedAt < 300) return true;

  const heardWords = heard.split(' ');
  const spokenWords = new Set(spoken.split(' '));
  return spoken.includes(heard)
    || (heardWords.length >= 3 && heardWords.filter((word) => spokenWords.has(word)).length / heardWords.length >= 0.8);
}

function asSpokenText(markdown: string) {
  return markdown
    .replace(/\x60{3}[\s\S]*?\x60{3}/g, '')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s<>]+/g, '')
    .replace(/[*_#\x60~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type VoiceCallbacks = {
  onState: (state: VoiceState) => void;
  onDraft: (draft: string) => void;
  onTurn: (text: string) => Promise<string | undefined>;
};

export class ChatVoice {
  private state = idleVoice;
  private recognition?: BrowserRecognition;
  private utterance?: SpeechSynthesisUtterance;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private speechTimer?: ReturnType<typeof setTimeout>;
  private session = 0;
  private draft = '';
  private spokenWords = '';
  private speakingSince = 0;
  private readonly view: SpeechWindow;
  private readonly callbacks: VoiceCallbacks;

  constructor(view: SpeechWindow, callbacks: VoiceCallbacks) {
    this.view = view;
    this.callbacks = callbacks;
  }

  toggleDictation(draft: string) {
    if (this.state.mode === 'dictation') {
      this.stop();
      return;
    }
    this.start('dictation', draft);
  }

  toggleLive() {
    if (this.state.mode === 'live') {
      this.stop();
      return;
    }
    this.start('live');
  }

  stop(error = '', notify = true) {
    this.session += 1;
    clearTimeout(this.retryTimer);
    this.closeMic();
    this.cancelSpeech();
    this.state = { ...idleVoice, error };
    if (notify) this.callbacks.onState(this.state);
  }

  skipAnswer() {
    if (this.state.phase !== 'speaking') return;
    this.cancelSpeech();
    this.closeMic();
    this.update({ phase: 'starting' });
    this.scheduleListen(200);
  }

  private get recognitionType() {
    return this.view.SpeechRecognition ?? this.view.webkitSpeechRecognition;
  }

  private start(mode: 'live' | 'dictation', draft = '') {
    this.stop('', false);
    if (!this.view.isSecureContext) {
      this.stop('O microfone precisa de HTTPS ou localhost.');
      return;
    }
    if (!this.recognitionType || (mode === 'live' && (!this.view.speechSynthesis || !this.view.SpeechSynthesisUtterance))) {
      this.stop('Este navegador não oferece suporte a esse modo de voz. Você pode continuar pelo chat de texto.');
      return;
    }
    this.draft = draft.trim();
    this.update({ mode, phase: 'starting' });
    this.listen();
  }

  private listen() {
    const Recognition = this.recognitionType;
    if (!Recognition || this.recognition || this.state.mode === 'off' || this.state.phase === 'thinking') return;
    const recognition = new Recognition();
    this.recognition = recognition;
    let finalText = '';
    recognition.lang = 'pt-BR';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onstart = () => {
      if (this.recognition === recognition && !this.utterance) this.update({ phase: 'listening' });
    };
    recognition.onresult = ({ results }) => {
      if (this.recognition !== recognition) return;
      const entries = Array.from(results);
      const transcript = entries.map((entry) => entry[0].transcript.trim()).join(' ').trim();
      if (!transcript) return;
      if (this.state.mode === 'dictation') {
        this.callbacks.onDraft([this.draft, transcript].filter(Boolean).join(' ').slice(0, 500));
        return;
      }
      if (this.utterance && isSpeakerEcho(transcript, this.spokenWords, this.speakingSince)) return;
      finalText = entries.filter((entry) => entry.isFinal).map((entry) => entry[0].transcript.trim()).join(' ').trim();
      this.update({ transcript });
      if (this.utterance && finalText) void this.submitTurn(finalText);
    };
    recognition.onerror = ({ error }) => {
      if (this.recognition !== recognition) return;
      if (error === 'no-speech' && this.state.mode === 'live') return;
      this.stop(SPEECH_ERRORS[error] ?? (error === 'no-speech'
        ? 'Nenhuma fala detectada. Toque no microfone para tentar novamente.'
        : 'Não foi possível reconhecer a voz. Tente novamente ou use o chat de texto.'));
    };
    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.recognition = undefined;
      if (this.state.mode === 'dictation') this.stop();
      else if (finalText) void this.submitTurn(finalText);
      else {
        if (!this.utterance) this.update({ phase: 'starting', transcript: '' });
        this.scheduleListen(300);
      }
    };
    try {
      recognition.start();
    } catch {
      this.stop('Não foi possível iniciar o microfone. Tente novamente.');
    }
  }

  private async submitTurn(text: string) {
    const session = this.session;
    this.closeMic();
    this.cancelSpeech();
    this.update({ phase: 'thinking', transcript: '' });
    const answer = await this.callbacks.onTurn(text);
    if (session !== this.session) return;
    if (answer) this.speak(answer);
    else this.stop();
  }

  private speak(reply: string) {
    const spoken = asSpokenText(reply);
    const synthesis = this.view.speechSynthesis;
    const Utterance = this.view.SpeechSynthesisUtterance;
    if (!spoken || !synthesis || !Utterance) {
      this.update({ phase: 'starting' });
      this.scheduleListen(200);
      return;
    }

    const utterance = new Utterance(spoken);
    this.utterance = utterance;
    this.spokenWords = words(spoken);
    this.speakingSince = Date.now();
    utterance.lang = 'pt-BR';
    const voices = synthesis.getVoices();
    const brazilian = voices.find((voice) => voice.lang.toLowerCase() === 'pt-br')
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('pt'));
    if (brazilian) utterance.voice = brazilian;

    utterance.onstart = () => {
      if (this.utterance !== utterance) return;
      this.speakingSince = Date.now();
      this.scheduleListen(400);
    };
    utterance.onend = () => {
      if (this.utterance === utterance) this.skipAnswer();
    };
    utterance.onerror = () => {
      if (this.utterance === utterance) this.stop('Não foi possível reproduzir a resposta. Ela está no histórico do chat.');
    };
    this.update({ phase: 'speaking' });
    try {
      synthesis.speak(utterance);
      this.speechTimer = setTimeout(() => {
        if (this.utterance === utterance) this.skipAnswer();
      }, 90000);
    } catch {
      this.stop('Não foi possível reproduzir a resposta. Ela está no histórico do chat.');
    }
  }

  private closeMic() {
    const recognition = this.recognition;
    this.recognition = undefined;
    if (!recognition) return;
    recognition.onstart = recognition.onend = null;
    recognition.onerror = recognition.onresult = null;
    recognition.abort();
  }

  private cancelSpeech() {
    clearTimeout(this.speechTimer);
    const utterance = this.utterance;
    this.utterance = undefined;
    if (!utterance) return;
    utterance.onstart = utterance.onend = utterance.onerror = null;
    this.view.speechSynthesis?.cancel();
  }

  private scheduleListen(delay: number) {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.listen(), delay);
  }

  private update(next: Partial<VoiceState>) {
    this.state = { ...this.state, ...next };
    this.callbacks.onState(this.state);
  }
}
