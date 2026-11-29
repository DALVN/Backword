export type Difficulty = 1 | 2 | 3

export interface WordSense {
  id: string
  partOfSpeech: string
  definition: string
  difficulty: Difficulty
  acceptedAnswers: string[]
  examples?: string[]
}

export interface DictionaryWord {
  word: string
  normalizedAnswer: string
  spellingVariants: string[]
  senses: WordSense[]
}
