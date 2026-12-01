import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatVoice } from '../src/lib/chatVoice.ts';
import type { VoiceState } from '../src/lib/chatVoice.ts';

type ResultEvent = { results: Array<{ isFinal: boolean; 0: { transcript: string } }> };

function createVoice(answer: (message: string) => Promise<string | undefined>) {
  const recognitions: Recognition[] = [];
  const utterances: Utterance[] = [];
  const states: VoiceState[] = [];
  const drafts: string[] = [];
  const questions: string[] = [];
  let cancellations = 0;

  class Recognition {
    onstart?: () => void;
    onend?: () => void;
    onerror?: (event: { error: string }) => void;
    onresult?: (event: ResultEvent) => void;
    aborted = false;
    start() { this.onstart?.(); }
    abort() { this.aborted = true; }
    say(transcript: string, isFinal = true) {
      this.onresult?.({ results: [{ isFinal, 0: { transcript } }] });
    }
    constructor() { recognitions.push(this); }
  }

  class Utterance {
    text: string;
    lang = '';
    onstart?: () => void;
    onend?: () => void;
    constructor(text: string) { this.text = text; }
  }

  const view = {
    isSecureContext: true,
    SpeechRecognition: Recognition,
    SpeechSynthesisUtterance: Utterance,
    speechSynthesis: {
      getVoices: () => [{ lang: 'pt-BR' }],
      speak: (utterance: Utterance) => { utterances.push(utterance); utterance.onstart?.(); },
      cancel: () => { cancellations += 1; },
    },
  } as unknown as ConstructorParameters<typeof ChatVoice>[0];

  const voice = new ChatVoice(view, {
    onState: (state) => states.push(state),
    onDraft: (draft) => drafts.push(draft),
    onTurn: (question) => { questions.push(question); return answer(question); },
  });

  return { voice, recognitions, utterances, states, drafts, questions, cancellations: () => cancellations };
}

test('live voice sends final phrases once, reads the answer and resumes listening', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { voice, recognitions, utterances, states, questions } = createVoice(async () => '**Veja** [meu GitHub](https://example.com) para os projetos.');
  t.after(() => voice.stop());
  voice.toggleLive();
  recognitions[0].say('Quais projetos', false);
  assert.deepEqual(questions, []);
  recognitions[0].say('Quais projetos você fez?');
  recognitions[0].onend?.();
  await Promise.resolve();

  assert.deepEqual(questions, ['Quais projetos você fez?']);
  assert.equal(utterances[0].lang, 'pt-BR');
  assert.equal(utterances[0].text, 'Veja meu GitHub para os projetos.');
  assert.equal(states.at(-1)?.phase, 'speaking');
  utterances[0].onend?.();
  t.mock.timers.tick(200);
  assert.equal(states.at(-1)?.phase, 'listening');
  assert.equal(recognitions.length, 2);
});

test('speaker echo is ignored and a new spoken question interrupts the answer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { voice, recognitions, questions, cancellations } = createVoice(async () => 'Construo interfaces com React.');
  t.after(() => voice.stop());
  voice.toggleLive();
  recognitions[0].say('Qual stack você usa?');
  recognitions[0].onend?.();
  await Promise.resolve();
  t.mock.timers.tick(400);

  recognitions[1].say('Construo interfaces com React');
  assert.equal(questions.length, 1);
  recognitions[1].say('Pode me passar seu contato?');
  assert.deepEqual(questions, ['Qual stack você usa?', 'Pode me passar seu contato?']);
  assert.equal(cancellations(), 1);
  assert.equal(recognitions[1].aborted, true);
});

test('ending voice suppresses a late answer and dictation only fills the draft', async (t) => {
  const response = Promise.withResolvers<string>();
  const { voice, recognitions, utterances, states, drafts, questions } = createVoice(() => response.promise);
  t.after(() => voice.stop());
  voice.toggleLive();
  recognitions[0].say('Fale sobre você');
  recognitions[0].onend?.();
  voice.toggleLive();
  response.resolve('Resposta depois de encerrar.');
  await Promise.resolve();
  assert.equal(utterances.length, 0);
  assert.equal(states.at(-1)?.mode, 'off');

  voice.toggleDictation('Conte');
  recognitions[1].say('sobre a BooPay');
  recognitions[1].onend?.();
  assert.deepEqual(drafts, ['Conte sobre a BooPay']);
  assert.deepEqual(questions, ['Fale sobre você']);
});

test('microphone permission errors exit the voice session and leave a recovery message', (t) => {
  const { voice, recognitions, states, questions } = createVoice(async () => '');
  t.after(() => voice.stop());
  voice.toggleLive();
  recognitions[0].onerror?.({ error: 'not-allowed' });
  assert.equal(recognitions[0].aborted, true);
  assert.equal(states.at(-1)?.mode, 'off');
  assert.match(states.at(-1)?.error ?? '', /permissão/);
  assert.deepEqual(questions, []);
});
