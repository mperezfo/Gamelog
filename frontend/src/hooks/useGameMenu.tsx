import { GameContextMenu } from '../components/GameContextMenu'
import type { Game } from '../types/game'
import { useContextMenu } from './useContextMenu'

/** A game's menu for an element that stands for it: spread `triggerProps`
 * on the element and draw `gameMenu` beside it. */
export function useGameMenu<T extends HTMLElement = HTMLButtonElement>(game: Game) {
  const { triggerProps, menu } = useContextMenu<T>()
  return { triggerProps, gameMenu: <GameContextMenu game={game} menu={menu} /> }
}
