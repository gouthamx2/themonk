/**
 * Standardized error format returned by all service functions:
 * { code: string, message: string, details: string | null, raw: unknown }
 */

const KNOWN_ERROR_MESSAGES = {
  UNAUTHENTICATED: 'Please sign in before continuing.',
  FORBIDDEN: 'You do not have permission to perform this action.',
  INVALID_QR: 'Invalid table QR code.',
  TABLE_NOT_FOUND: 'This table could not be found or is currently inactive.',
  TABLE_INACTIVE: 'This table is currently inactive.',
  SESSION_HAS_ACTIVE_ORDERS: 'Finish or reject the open orders before closing this table.',
  SESSION_NOT_FOUND: 'Table session could not be found.',
  INVALID_SESSION: 'Your table session has ended. Please scan the QR code again.',
  STALL_UNAVAILABLE: 'This stall is currently closed or unavailable.',
  EMPTY_ORDER: 'Please add at least one item before placing your order.',
  TOO_MANY_ITEMS: 'An order can contain at most 50 line items.',
  INVALID_ITEM: 'One of the items in your cart is invalid.',
  INVALID_MENU_ITEM_ID: 'One of the selected menu items is invalid.',
  INVALID_QUANTITY: 'Item quantity must be a whole number between 1 and 99.',
  MENU_ITEM_NOT_FOUND: 'One of the selected items does not belong to this stall.',
  ITEM_UNAVAILABLE: 'One of the items in your cart is currently sold out.',
  ORDER_NOT_FOUND: 'Order could not be found.',
  INVALID_STATUS: 'Invalid order status.',
  INVALID_STATUS_TRANSITION: 'This order cannot move to that status right now.',
}

export function normalizeError(error, fallbackMessage = 'Something went wrong. Please try again.') {
  if (!error) {
    return { code: 'UNKNOWN_ERROR', message: fallbackMessage, details: null, raw: null }
  }

  const rawMessage = typeof error === 'string' ? error : error.message || fallbackMessage

  // Parse structured prefixes raised by our Postgres RPCs (e.g. "ITEM_UNAVAILABLE: ...")
  const prefixMatch = rawMessage.match(/^([A-Z_]+):\s*(.*)$/)
  if (prefixMatch) {
    const [, code, detail] = prefixMatch
    return {
      code,
      message: detail || KNOWN_ERROR_MESSAGES[code] || fallbackMessage,
      details: detail || null,
      raw: error,
    }
  }

  // Common Postgres / PostgREST error codes
  if (error.code === '42501') {
    return {
      code: 'FORBIDDEN',
      message: KNOWN_ERROR_MESSAGES.FORBIDDEN,
      details: rawMessage,
      raw: error,
    }
  }

  if (error.code === '23505') {
    return {
      code: 'DUPLICATE_RECORD',
      message: 'A record with the same value already exists.',
      details: rawMessage,
      raw: error,
    }
  }

  if (error.code === '23503') {
    return {
      code: 'REFERENCE_CONSTRAINT',
      message: 'This record is linked to existing data and cannot be deleted.',
      details: rawMessage,
      raw: error,
    }
  }

  if (error.code === 'PGRST116') {
    return {
      code: 'NOT_FOUND',
      message: 'The requested record was not found.',
      details: rawMessage,
      raw: error,
    }
  }

  return {
    code: error.code || 'BACKEND_ERROR',
    message: rawMessage || fallbackMessage,
    details: error.details || null,
    raw: error,
  }
}

/**
 * Helper to return a consistent { data, error } result object from service functions.
 */
export function ok(data) {
  return { data, error: null }
}

export function fail(error, fallbackMessage) {
  return { data: null, error: normalizeError(error, fallbackMessage) }
}
