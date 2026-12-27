import { useEffect, useState } from 'react'
import { CartContext } from './cartStore.js'

const CART_STORAGE_KEY = 'oldmonk-cart'

// sessionStorage survives a reload of this tab and is cleared when the tab closes.
// Storage can be unavailable or hold bad data, so fall back to an empty cart.
function loadSavedCart() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CART_STORAGE_KEY))
    if (saved?.stall?.id && Array.isArray(saved.items) && saved.items.length > 0) {
      return saved
    }
  } catch {
    // ignore
  }
  return { stall: null, items: [], orderNote: '' }
}

// Holds shopping cart state across all customer views.
// Enforces the business rule: one order can contain items from one stall only.
function CartProvider({ children }) {
  const [savedCart] = useState(loadSavedCart)
  const [stall, setStall] = useState(savedCart.stall)
  const [items, setItems] = useState(savedCart.items)
  const [orderNote, setOrderNote] = useState(savedCart.orderNote ?? '')

  useEffect(() => {
    try {
      sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ stall, items, orderNote }))
    } catch {
      // The cart still works in memory.
    }
  }, [stall, items, orderNote])

  // Returns { ok: true } when added, or { ok: false, reason: 'different-stall', existingStall }
  // so the UI can ask the customer before clearing their current cart.
  function addItem(item, targetStall) {
    if (stall && stall.id !== targetStall.id && items.length > 0) {
      return {
        ok: false,
        reason: 'different-stall',
        existingStall: stall,
      }
    }

    setStall(targetStall)
    setItems((prevItems) => {
      const existing = prevItems.find((entry) => entry.id === item.id)
      if (existing) {
        return prevItems.map((entry) =>
          entry.id === item.id
            ? { ...entry, quantity: entry.quantity + 1 }
            : entry
        )
      }

      return [
        ...prevItems,
        {
          id: item.id,
          name: item.name,
          price: item.price,
          category: item.category,
          quantity: 1,
          instruction: '',
        },
      ]
    })

    return { ok: true }
  }

  function replaceCartAndAdd(item, targetStall) {
    setStall(targetStall)
    setOrderNote('')
    setItems([
      {
        id: item.id,
        name: item.name,
        price: item.price,
        category: item.category,
        quantity: 1,
        instruction: '',
      },
    ])
  }

  function updateQuantity(itemId, nextQuantity) {
    if (nextQuantity <= 0) {
      removeItem(itemId)
      return
    }

    setItems((prevItems) =>
      prevItems.map((entry) =>
        entry.id === itemId ? { ...entry, quantity: nextQuantity } : entry
      )
    )
  }

  function updateItemInstruction(itemId, instruction) {
    setItems((prevItems) =>
      prevItems.map((entry) =>
        entry.id === itemId ? { ...entry, instruction } : entry
      )
    )
  }

  function removeItem(itemId) {
    setItems((prevItems) => {
      const updated = prevItems.filter((entry) => entry.id !== itemId)
      if (updated.length === 0) {
        setStall(null)
        setOrderNote('')
      }
      return updated
    })
  }

  function clearCart() {
    setStall(null)
    setItems([])
    setOrderNote('')
  }

  const itemCount = items.reduce((sum, entry) => sum + entry.quantity, 0)
  const subtotal = items.reduce(
    (sum, entry) => sum + entry.price * entry.quantity,
    0
  )
  // No online taxes or delivery fees — payment is at the counter.
  const total = subtotal

  const value = {
    stall,
    items,
    orderNote,
    itemCount,
    subtotal,
    total,
    addItem,
    replaceCartAndAdd,
    updateQuantity,
    updateItemInstruction,
    removeItem,
    setOrderNote,
    clearCart,
  }

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export default CartProvider
