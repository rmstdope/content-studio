import { useState } from 'react'

/** The browser-storage key of how the takes of every track are ordered. */
export const ORDER_KEY = 'content-studio.takes-order'

/** How a track's takes are listed: by their number, or the best fit to the brief first. */
export type TakeOrder = 'number' | 'fit'

/** The browser's local storage, or nothing where it is blocked. */
function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** The order the person chose last; by number when none was or the browser keeps nothing. */
export function readOrder(
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
): TakeOrder {
  try {
    return storage?.getItem(ORDER_KEY) === 'fit' ? 'fit' : 'number'
  } catch {
    return 'number'
  }
}

/** Remembers the order in the browser only, for every track; a refused write is ignored. */
export function writeOrder(
  order: TakeOrder,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(ORDER_KEY, order)
  } catch {
    // The choice just is not remembered.
  }
}

/** The order of the takes and a way to change it, which remembers it. */
export function useTakeOrder(): [TakeOrder, (order: TakeOrder) => void] {
  const [order, set] = useState<TakeOrder>(() => readOrder())
  return [
    order,
    (next) => {
      writeOrder(next)
      set(next)
    },
  ]
}
