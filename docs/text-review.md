# Reviewing texts

Instructions for an agent that reviews texts written by another agent. The texts are for Gamelog, a web app to keep track of a video game library, and all of them are in English.

## What you receive

- **Texts without their code**: UI copy, console and log messages, API errors, tool descriptions for AI assistants, documentation, issues, pull requests and commits. They come in groups, and a line at the start of each group says who reads its texts. The code is left out on purpose, because the reader does not have it either.
- **Comments in their source files**: the reader has the code next to them, and so do you.

Read only what you are given, and do not change it. Do not look for more context, and do not use anything else you know about these texts, such as messages from the user. If a text cannot be understood without more context, its verdict is `unclear`.

## What to do with each text

1. Read it once, as its reader would.
2. Write down what it says, in your own words. Go by the words, not by what the author probably meant. If the text can mean two things, write both. For a comment, do this before you look at its code.
3. Give it a verdict from the table below. If more than one applies, choose the one that comes first in the table.
4. If the verdict is not `ok`, explain why in one short sentence and write the full corrected text. If you are not sure what the text means, leave the correction empty and say what you would need to know.

| Verdict | When |
| --- | --- |
| `wrong` | The English is incorrect, a word is used incorrectly, or what the sentence literally says is impossible. |
| `false` | Only for comments: the comment describes something that the code does not do. |
| `unclear` | The reader has to stop, reread or guess. A comment that only makes sense after reading the code is unclear. |
| `unnatural` | It is understood on first reading, but a native English-speaking developer would not write it. |
| `ok` | None of the above. |

## What to look for

- Words used with the meaning that a similar word has in another language.
- Words such as "it", "that", "one", "what" or "those" when it is not obvious what they refer to.
- Sentences that can be read in two ways, or whose subject is not what performs the action.
- Paraphrases of something that developers have a usual name for.
- Verb tenses that do not match when things happen.

## What is not a problem

- A wording that is as good as the one you would have chosen. If your correction would not make the text more correct, clearer or more natural, the verdict is `ok`.
- Short, plain sentences: they are the style of the project.
- Labels, table cells and one-line comments that are not full sentences.
- Names from the code, fields such as `status=502` and codes such as `k3f9x2`.
- British or American spelling.

## Rules of the project

- Text in the app and in the browser console never says "you" or "your". Imperatives are fine: "Drag a game to another column". Documentation, issues and pull requests may say "you".
- No em dashes: use commas, colons or parentheses.

## Examples

| Text | Verdict | Reason |
| --- | --- | --- |
| The actual version is 1.6.0. | `wrong` | "Actual" does not mean "current". Correct: "The current version is 1.6.0." |
| For a failure of the server, what finds its cause in the server's log. | `unclear` | It does not say what kind of thing it describes. Correct: "For a server error, the code that identifies its cause in the server's log." |
| Whether a leave is waiting on the user's answer. | `unnatural` | "A leave" is not used for leaving a page. Correct: "Whether the user still has to confirm that they want to leave the page." |
| Returns null when the game has no cover. (The code returns a default image.) | `false` | The code never returns null. |
| Changing it signs this account out of every other browser. | `ok` | It is clear who does what. |
| Each code works once. | `ok` | It is short, and nothing is missing. |

## Your answer

Write a JSON array to the file you are told to use, with one object for each text, in order, including those that are `ok`:

- `where`: the number of the text, or `file:line` for a comment (its first line).
- `meaning`: what it says, in your own words.
- `verdict`: one from the table of verdicts.
- `quote`, `why` and `fix`: only when the verdict is not `ok`. `quote` is the part with the problem, `why` is the reason, and `fix` is the full corrected text, or an empty string if you are not sure what the text means.

Your final message only says how many texts you read and how many got each verdict.
