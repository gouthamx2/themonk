import { supabase } from '../lib/supabaseClient.js'
import { ORDER_STATUS, ORDER_WITH_ITEMS_SELECT } from '../lib/constants.js'
import { fail, ok } from '../lib/errors.js'
import { ensureCustomerAuth } from './authService.js'

/** Ordered progression steps for Customer order tracking stepper */
export const ORDER_STATUS_STEPS = [
  ORDER_STATUS.PENDING,
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.READY,
  ORDER_STATUS.COMPLETED,
]

/** Human-readable status labels and descriptions shared by Customer UI */
export const ORDER_STATUS_META = {
  [ORDER_STATUS.PENDING]: {
    label: 'Pending',
    description: 'Order sent to the stall. Waiting for confirmation.',
  },
  [ORDER_STATUS.ACCEPTED]: {
    label: 'Accepted',
    description: 'The stall has accepted your order.',
  },
  [ORDER_STATUS.PREPARING]: {
    label: 'Preparing',
    description: 'Your food is being freshly prepared.',
  },
  [ORDER_STATUS.READY]: {
    label: 'Ready',
    description: 'Your order is ready! Please pay and collect at the counter.',
  },
  [ORDER_STATUS.COMPLETED]: {
    label: 'Completed',
    description: 'Order picked up and completed. Enjoy your meal!',
  },
  [ORDER_STATUS.REJECTED]: {
    label: 'Rejected',
    description: 'The stall could not accept this order. Please check with the counter.',
  },
}

/**
 * Fetch all active stalls dynamically (never hardcoded).
 */
export async function fetchActiveStalls() {
  try {
    const { data, error } = await supabase
      .from('stalls')
      .select('id, name, description, image_url, is_active, created_at')
      .eq('is_active', true)
      .order('name', { ascending: true })

    if (error) return fail(error, 'Could not load stalls.')
    return ok(data ?? [])
  } catch (err) {
    return fail(err, 'Could not load stalls.')
  }
}

/**
 * Fetch active menu categories for a specific stall.
 */
export async function fetchCategories(stallId) {
  try {
    if (!stallId) {
      return fail({ code: 'VALIDATION_ERROR', message: 'stallId is required.' })
    }

    const { data, error } = await supabase
      .from('menu_categories')
      .select('id, stall_id, name, display_order, is_active')
      .eq('stall_id', stallId)
      .eq('is_active', true)
      .order('display_order', { ascending: true })
      .order('name', { ascending: true })

    if (error) return fail(error, 'Could not load menu categories.')
    return ok(data ?? [])
  } catch (err) {
    return fail(err, 'Could not load menu categories.')
  }
}

/**
 * Fetch a stall's active categories and menu items (including sold-out ones) together.
 * Returns { stallId, categories, items }.
 */
export async function fetchStallMenu(stallId) {
  try {
    if (!stallId) {
      return fail({ code: 'VALIDATION_ERROR', message: 'stallId is required.' })
    }

    const [categoriesRes, itemsRes] = await Promise.all([
      fetchCategories(stallId),
      supabase
        .from('menu_items')
        .select('id, stall_id, category_id, name, description, price, image_url, is_veg, is_available')
        .eq('stall_id', stallId)
        .order('name', { ascending: true }),
    ])

    if (categoriesRes.error) return categoriesRes
    if (itemsRes.error) return fail(itemsRes.error, 'Could not load menu items.')

    return ok({
      stallId,
      categories: categoriesRes.data,
      items: itemsRes.data ?? [],
    })
  } catch (err) {
    return fail(err, 'Could not load stall menu.')
  }
}

/**
 * Join the table's current active session (or start a new one if none exists).
 * Automatically creates/reuses an anonymous customer auth session first.
 */
export async function joinOrStartTableSession(qrIdentifier) {
  try {
    if (!qrIdentifier || !qrIdentifier.trim()) {
      return fail({ code: 'INVALID_QR', message: 'A valid table QR identifier is required.' })
    }

    const authResult = await ensureCustomerAuth()
    if (authResult.error) return authResult

    const { data, error } = await supabase.rpc('join_or_start_table_session', {
      p_qr_identifier: qrIdentifier.trim(),
    })

    if (error) return fail(error, 'Could not start or join the table session.')
    return ok(data)
  } catch (err) {
    return fail(err, 'Could not start or join the table session.')
  }
}

/**
 * Place an order atomically using server-side authoritative prices.
 * Client-supplied prices/totals are intentionally ignored and stripped.
 *
 * @param {object} params
 * @param {string} params.sessionId
 * @param {string} params.stallId
 * @param {Array<{menu_item_id: string, quantity: number, special_instructions?: string}>} params.items
 * @param {string | null} [params.customerNote]
 */
export async function placeOrder({ sessionId, stallId, items, customerNote = null }) {
  try {
    if (!sessionId || !stallId) {
      return fail({ code: 'VALIDATION_ERROR', message: 'sessionId and stallId are required.' })
    }

    if (!Array.isArray(items) || items.length === 0) {
      return fail({ code: 'EMPTY_ORDER', message: 'Please add at least one item to your order.' })
    }

    const sanitizedItems = items.map((item) => ({
      menu_item_id: item.menu_item_id,
      quantity: Number(item.quantity),
      special_instructions: item.special_instructions ?? null,
    }))

    const trimmedNote = typeof customerNote === 'string' && customerNote.trim()
      ? customerNote.trim()
      : null

    const { data, error } = await supabase.rpc('create_order', {
      p_session_id: sessionId,
      p_stall_id: stallId,
      p_items: sanitizedItems,
      p_customer_note: trimmedNote,
    })

    if (error) return fail(error, 'Could not place your order.')
    return ok(data)
  } catch (err) {
    return fail(err, 'Could not place your order.')
  }
}

/**
 * Retrieve all orders belonging to the customer's authorized active table session.
 */
export async function fetchSessionOrders(sessionId) {
  try {
    if (!sessionId) {
      return fail({ code: 'VALIDATION_ERROR', message: 'sessionId is required.' })
    }

    const { data, error } = await supabase
      .from('orders')
      .select(ORDER_WITH_ITEMS_SELECT)
      .eq('session_id', sessionId)
      .order('created_at', { ascending: false })

    if (error) return fail(error, 'Could not load your orders.')
    return ok(data ?? [])
  } catch (err) {
    return fail(err, 'Could not load your orders.')
  }
}
