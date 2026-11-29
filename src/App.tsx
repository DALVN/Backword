import { useEffect, useRef, useState } from 'react'
import './App.css'


import type { DictionaryWord } from './types/dictionary'

type DictionaryManifest = {
  difficulties: Record<string, {
    count: number
    files: { file: string; count: number }[]
  }>
}


const DICTIONARY_BASE_URL =
  'https://raw.githubusercontent.com/DALVN/word-reveal-dictionary/main/public/dictionary'

async function loadDictionaryForRun(): Promise<DictionaryWord[]> {
  const manifestResponse = await fetch(
    `${DICTIONARY_BASE_URL}/dictionary.json`
  )

  if (!manifestResponse.ok) {
    throw new Error('Could not load the dictionary manifest.')
  }

  const manifest = (await manifestResponse.json()) as DictionaryManifest

  const selectedShards = [1, 2, 3].map((difficulty) => {
    const group = manifest.difficulties[String(difficulty)]

    if (!group || group.files.length === 0) {
      throw new Error(`No dictionary data for difficulty ${difficulty}.`)
    }

    let randomPosition = Math.random() * group.count

    const shard = group.files.find((file) => {
      randomPosition -= file.count
      return randomPosition < 0
    }) ?? group.files[group.files.length - 1]

    return shard.file
  })

  const pools = await Promise.all(
    selectedShards.map(async (file) => {
      const response = await fetch(`${DICTIONARY_BASE_URL}/${file}`)

      if (!response.ok) {
        throw new Error(`Could not load dictionary file: ${file}`)
      }

      return (await response.json()) as DictionaryWord[]
    })
  )

  return pools.flat()
}

function createSeededRandom(seedText: string) {
  let seed = 0

  for (let i = 0; i < seedText.length; i++) {
    seed = Math.imul(31, seed) + seedText.charCodeAt(i)
  }

  return function () {
    seed += 0x6D2B79F5
    let value = seed
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function shuffleWords(
  items: DictionaryWord[],
  random: () => number
): DictionaryWord[] {
  const shuffled = [...items]

  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }

  return shuffled
}

function selectRunWords(
  dictionary: DictionaryWord[],
  dateKey: string
): DictionaryWord[] {
  const questionCount = 10

  const random = createSeededRandom(`word-reveal-${dateKey}`)

  const targets = [
    { difficulty: 1, ratio: 0.4 },
    { difficulty: 2, ratio: 0.4 },
    { difficulty: 3, ratio: 0.2 },
  ]

  const quotas = targets.map((target) => {
    const exact = questionCount * target.ratio

    return {
      difficulty: target.difficulty,
      count: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    }
  })

  let remaining =
    questionCount - quotas.reduce((sum, item) => sum + item.count, 0)

  quotas.sort((a, b) => b.remainder - a.remainder)

  for (let i = 0; i < remaining; i++) {
    quotas[i].count++
  }

  const selected: DictionaryWord[] = []

  for (const quota of quotas) {
    const available = shuffleWords(
      dictionary.filter(
        (word) =>
          word.senses[0]?.difficulty === quota.difficulty &&
          !selected.includes(word)
      ),
      random
    )

    selected.push(...available.slice(0, quota.count))
  }

  return shuffleWords(selected, random)
}

function App() {
  const [wordIndex, setWordIndex] = useState(0)
  const [selectedPosition, setSelectedPosition] = useState<number | null>(null)
  const [revealedPositions, setRevealedPositions] = useState<number[]>([])
  const [gameStarted, setGameStarted] = useState(false)
  const [timeLeft, setTimeLeft] = useState(30)
  const [guess, setGuess] = useState('')
  const [feedback, setFeedback] = useState('')
  const [completed, setCompleted] = useState(false)

  const [runWords, setRunWords] = useState<DictionaryWord[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const currentWord = runWords[wordIndex]
  const currentSense = currentWord?.senses[0]
  const guessInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (gameStarted && timeLeft > 0) {
      guessInputRef.current?.focus()
    }
  }, [gameStarted, wordIndex])
  
  // Countdown
  useEffect(() => {
    if (!gameStarted || timeLeft === 0) return

    const timer = setInterval(() => {
      setTimeLeft((previous) => Math.max(previous - 1, 0))
    }, 1000)

    return () => clearInterval(timer)
  }, [gameStarted, timeLeft])

  // Reveal one random hidden letter at 15 seconds
  useEffect(() => {
    if (!gameStarted || timeLeft !== 15 || !currentWord) return

    setRevealedPositions((current) => {
      const hidden = currentWord.normalizedAnswer
        .split('')
        .map((_, index) => index)
        .filter((index) => !current.includes(index))

      if (hidden.length === 0) return current

      const randomIndex = Math.floor(Math.random() * hidden.length)
      return [...current, hidden[randomIndex]]
    })
  }, [gameStarted, timeLeft, wordIndex])

  function startGame() {
    if (selectedPosition === null) return

    setRevealedPositions([selectedPosition])
    setFeedback('')
    setGameStarted(true)
  }

  async function startNewRun(askBeforeReset = true) {
    if (
      askBeforeReset &&
      gameStarted &&
      timeLeft > 0 &&
      !completed
    ) {
      if (!window.confirm('Start a new run? Your current progress will be lost.')) {
        return
      }
    }

    setLoading(true)
    setLoadError('')

    try {
      const dictionaryPool = await loadDictionaryForRun()
      const newRunWords = selectRunWords(
        dictionaryPool,
        Math.random().toString(36)
      )

      if (newRunWords.length !== 10) {
        throw new Error('Not enough words were loaded for a complete run.')
      }

      setRunWords(newRunWords)
      setWordIndex(0)
      setSelectedPosition(null)
      setRevealedPositions([])
      setGameStarted(false)
      setTimeLeft(30)
      setGuess('')
      setFeedback('')
      setCompleted(false)
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'An unknown loading error occurred.'
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void startNewRun(false)
  }, [])
  function checkGuess(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
  
    if (!currentSense || !guess.trim() || timeLeft === 0) return
  
    const normalizedGuess = guess.trim().toUpperCase()
  
    if (currentSense.acceptedAnswers.includes(normalizedGuess)) {
      if (wordIndex === runWords.length - 1) {
        setCompleted(true)
        setGameStarted(false)
      } else {
        setWordIndex((previous) => previous + 1)
        setSelectedPosition(null)
        setRevealedPositions([])
        setTimeLeft(30)
        setGameStarted(false)
        setFeedback('Correct! Choose a letter for the next word.')
      }
  
      setGuess('')
    } else {
      setFeedback('Not quite. Try again!')
      setGuess('')
      guessInputRef.current?.focus()
    }
  }

  if (loading) {
    return (
      <main className="game">
        <h1>WORD REVEAL</h1>
        <p>Loading dictionary...</p>
      </main>
    )
  }

  if (loadError) {
    return (
      <main className="game">
        <h1>WORD REVEAL</h1>
        <p>Dictionary loading failed: {loadError}</p>
        <button onClick={() => void startNewRun(false)}>TRY AGAIN</button>
      </main>
    )
  }

  if (!currentWord || !currentSense) {
    return (
      <main className="game">
        <h1>WORD REVEAL</h1>
        <p>No words are available.</p>
        <button onClick={() => void startNewRun(false)}>TRY AGAIN</button>
      </main>
    )
  }

  if (completed) {
    return (
      <main className="game">
        <h1>WORD REVEAL</h1>
        <h2>Congratulations!</h2>
        <p>You completed all {runWords.length} words.</p>
        <button onClick={() => void startNewRun()}>
          NEW RUN
        </button>
      </main>
    )
  }

  return (
    <main className="game">
      <h1>WORD REVEAL</h1>

      <div className="progress">
        WORD {wordIndex + 1} OF {runWords.length}
      </div>

      {gameStarted && (
        <p className="timer">{timeLeft}</p>
      )}

      <div className="letters">
        {currentWord.normalizedAnswer.split('').map((letter, index) => {
          const isRevealed = revealedPositions.includes(index) || (!gameStarted && selectedPosition === index)

          return (
            <button
              type="button"
              className={`letter-box ${isRevealed ? 'revealed' : ''}`}
              key={index}
              onClick={() => {
                if (selectedPosition === null && !gameStarted) {
                  setSelectedPosition(index)
                }
              }}
              disabled={selectedPosition !== null || gameStarted}
            >
              {isRevealed ? letter : ''}
            </button>
          )
        })}
      </div>

      {!gameStarted && (
        <>

          <button
            className="start-button"
            disabled={selectedPosition === null}
            onClick={startGame}
          >
            START
          </button>
        </>
      )}

      {gameStarted && timeLeft > 0 && (
        <>
          <p className="definition">{currentSense.definition}</p>

          <form onSubmit={checkGuess}>
            
            <input
              ref={guessInputRef}
              type="text"
              value={guess}
              autoComplete="off"
              onChange={(event) => {
                const lettersOnly = event.target.value
                  .replace(/[^a-zA-Z]/g, '')
                  .toUpperCase()

                setGuess(lettersOnly)

                requestAnimationFrame(() => {
                  const input = guessInputRef.current
                  input?.setSelectionRange(
                    input.value.length,
                    input.value.length
                  )
                })
              }}
              onMouseDown={(event) => {
                event.preventDefault()
                guessInputRef.current?.focus()

                const input = guessInputRef.current
                input?.setSelectionRange(
                  input.value.length,
                  input.value.length
                )
              }}
              onSelect={() => {
                const input = guessInputRef.current

                if (input && input.selectionStart !== input.value.length) {
                  input.setSelectionRange(
                    input.value.length,
                    input.value.length
                  )
                }
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'ArrowLeft' ||
                  event.key === 'Home' ||
                  event.key === 'Shift' ||
                  ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a')
                ) {
                  event.preventDefault()
                }
              }}
              onBlur={() => {
                if (gameStarted && timeLeft > 0) {
                  window.setTimeout(() => {
                    guessInputRef.current?.focus()
                  }, 0)
                }
              }}
            />

            <button className="start-button" type="submit">
              SUBMIT GUESS
            </button>
          </form>
        </>
      )}

      {gameStarted && timeLeft > 0 && (
        <button onClick={() => void startNewRun()}>
          NEW RUN
        </button>
      )}

      {gameStarted && timeLeft === 0 && (
        <>
          <p className="definition">
            Time's up! The answer was {currentWord.normalizedAnswer}.
            <br />
            You completed {wordIndex} out of {runWords.length} words.
          </p>

          <button onClick={() => void startNewRun()}>
            NEW RUN
          </button>
        </>
      )}

    </main>
  )
}

export default App
