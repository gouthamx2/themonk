import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient.js'
import { ORDER_WITH_ITEMS_SELECT } from '../lib/constants.js'
import { normalizeError } from '../lib/errors.js'

/**
 * Reusable Realtime Orders hook for Customer, Manager, and Kitchen interfaces.
 *
 * Security: Supabase Realtime enforces PostgreSQL RLS per subscriber, so
 * users only ever receive events for rows they are authorized to SELECT.
 *
 * Reliability:
 *  - Deduplicates orders by `id` (prevents duplicates under rapid events or StrictMode).
 *  - Refetches the single affected order with nested items/table/stall on each event.
 *  - Always cleans up its channel subscription on unmount.
 *
 * @param {object} options
 * @param {string | null} [options.stallId]     - Filter for Manager / Kitchen dashboards
 * @param {string | null} [options.sessionId]   - Filter for Customer session tracker
 * @param {string[] | null} [options.statuses]  - Optional status whitelist (e.g. KITCHEN_ORDER_STATUSES)
 * @param {'asc' | 'desc'} [options.sortOrder]  - 'asc' for kitchen FIFO queue, 'desc' for newest first
 * @param {boolean} [options.enabled]           - Pause fetching/subscribing until auth & scope are ready
 */
export function useRealtimeOrders({
  stallId = null,
  sessionId = null,
  statuses = null,
  sortOrder = 'desc',
  enabled = true,
} = {}) {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(Boolean(enabled && (stallId || sessionId)))
  const [error, setError] = useState(null)
  const [connectionStatus, setConnectionStatus] = useState('idle')

  // Serialize statuses so array identity changes don't tear down the Realtime channel
  const statusesKey = useMemo(
    () => (Array.isArray(statuses) && statuses.length > 0 ? [...statuses].sort().join(',') : ''),
    [statuses]
  )
  const activeStatuses = useMemo(
    () => (statusesKey ? statusesKey.split(',') : null),
    [statusesKey]
  )

  const filterColumn = stallId ? 'stall_id' : sessionId ? 'session_id' : null
  const filterValue = stallId || sessionId || null
  const isActive = Boolean(enabled && filterColumn && filterValue)
  const ascending = sortOrder === 'asc'
  const isMountedRef = useRef(true)
  const instanceId = useId()
  // Lets a slow refetch for a previously selected stall be ignored
  const scopeRef = useRef(filterValue)

  const sortOrders = useCallback(
    (list) => {
      return [...list].sort((a, b) => {
        const diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        return ascending ? diff : -diff
      })
    },
    [ascending]
  )

  const fetchOrders = useCallback(async () => {
    if (!isActive) return

    let query = supabase
      .from('orders')
      .select(ORDER_WITH_ITEMS_SELECT)
      .eq(filterColumn, filterValue)
      .order('created_at', { ascending })

    if (activeStatuses) {
      query = query.in('status', activeStatuses)
    }

    const { data, error: queryError } = await query

    if (!isMountedRef.current || scopeRef.current !== filterValue) return

    if (queryError) {
      setError(normalizeError(queryError, 'Could not load orders.'))
      setLoading(false)
      return
    }

    // Deduplicate defensively by id
    const uniqueMap = new Map()
    for (const row of data ?? []) {
      uniqueMap.set(row.id, row)
    }

    setError(null)
    setOrders(sortOrders(Array.from(uniqueMap.values())))
    setLoading(false)
  }, [isActive, filterColumn, filterValue, ascending, activeStatuses, sortOrders])

  const upsertOrderById = useCallback(
    async (orderId) => {
      const { data, error: fetchError } = await supabase
        .from('orders')
        .select(ORDER_WITH_ITEMS_SELECT)
        .eq('id', orderId)
        .maybeSingle()

      if (!isMountedRef.current || fetchError) return

      setOrders((prev) => {
        const nextMap = new Map(prev.map((order) => [order.id, order]))

        if (!data || (activeStatuses && !activeStatuses.includes(data.status))) {
          nextMap.delete(orderId)
        } else {
          nextMap.set(data.id, data)
        }

        return sortOrders(Array.from(nextMap.values()))
      })
    },
    [activeStatuses, sortOrders]
  )

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!isActive) return undefined

    let cancelled = false
    scopeRef.current = filterValue

    const loadInitial = async () => {
      let query = supabase
        .from('orders')
        .select(ORDER_WITH_ITEMS_SELECT)
        .eq(filterColumn, filterValue)
        .order('created_at', { ascending })

      if (activeStatuses) {
        query = query.in('status', activeStatuses)
      }

      const { data, error: queryError } = await query
      if (cancelled || !isMountedRef.current) return

      if (queryError) {
        setError(normalizeError(queryError, 'Could not load orders.'))
        setLoading(false)
        return
      }

      const uniqueMap = new Map()
      for (const row of data ?? []) {
        uniqueMap.set(row.id, row)
      }

      setError(null)
      setOrders(sortOrders(Array.from(uniqueMap.values())))
      setLoading(false)
    }

    loadInitial()

    // Unique channel name per hook instance prevents collisions across components/StrictMode
    const channelName = `orders:${filterColumn}:${filterValue}:${instanceId}`

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `${filterColumn}=eq.${filterValue}`,
        },
        (payload) => {
          const changedOrderId = payload.new?.id || payload.old?.id
          if (!changedOrderId) return

          if (payload.eventType === 'DELETE') {
            setOrders((prev) => prev.filter((order) => order.id !== changedOrderId))
            return
          }

          upsertOrderById(changedOrderId)
        }
      )
      .subscribe((status) => {
        if (cancelled || !isMountedRef.current) return
        if (status === 'SUBSCRIBED') {
          setConnectionStatus('subscribed')
          // Catch up on changes missed before subscribing or while disconnected.
          fetchOrders()
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setConnectionStatus('error')
        }
      })

    // Phones pause background tabs, so reload when the page is visible again.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') fetchOrders()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', handleVisibility)
      supabase.removeChannel(channel)
    }
  }, [isActive, filterColumn, filterValue, ascending, activeStatuses, instanceId, sortOrders, upsertOrderById, fetchOrders])

  return {
    orders: isActive ? orders : [],
    loading: isActive ? loading : false,
    error: isActive ? error : null,
    connectionStatus: isActive ? connectionStatus : 'idle',
    refetch: fetchOrders,
  }
}
