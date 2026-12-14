import { questionKey, similarQuestion } from "../shared/normalize.js";
import { SPANISH_QUESTIONS, shuffleDeck } from "../shared/questions.js";

/** One deck per room. Only questions actually played count toward history. */
export class QuestionDeck {
  private cards = shuffleDeck(SPANISH_QUESTIONS);
  private generated: string[] = [];
  private played = new Map<string, string>();

  get remaining() { return this.cards.length; }
  get hasGenerated() { return this.generated.length > 0; }
  get count() { return this.played.size; }
  get recent() { return [...this.played.values()].slice(-30); }

  isNew(text: string): boolean {
    const key = questionKey(text);
    return !!key && ![...this.played.keys()].some(previous => similarQuestion(key, previous));
  }

  addBatch(questions: string[]): void {
    for (const text of questions) {
      const key = questionKey(text);
      if (this.isNew(text) && !this.generated.some(q => similarQuestion(key, questionKey(q)))) {
        this.generated.push(text.trim());
      }
    }
  }

  draw(custom?: string, useAI = false): string | undefined {
    const question = custom?.trim() || (useAI && this.generated[0]) || this.cards.at(-1);
    if (!question || question.length > 160 || !this.isNew(question)) return;
    const key = questionKey(question);
    this.played.set(key, question);
    const keep = (q: string) => !similarQuestion(key, questionKey(q));
    this.cards = this.cards.filter(keep);
    this.generated = this.generated.filter(keep);
    return question;
  }
}
