import { createPortal } from 'react-dom'
import { waitForWrites } from '#/collections/batch-writer'
import { useBoardAccess } from '#/components/boards/BoardAccessProvider'
import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Vec } from '#/types'
import type { Rect } from '#/lib/canvas/geometry'
import { screenToWorld, type ViewportTransform } from '#/lib/canvas/transform'
import { presenceLimit, tables, tabId, type Peer, type Notice, type Table } from '#/lib/collaboration/protocol'

interface Props {
  board: string
  container: RefObject<HTMLDivElement | null>
  viewport: ViewportTransform
  drag: { read: () => Map<string, Vec> }
  selected: Set<string>
  getRect: (id: string) => Rect | null
}

export function Collaboration({ board, container, viewport, drag, selected, getRect }: Props) {
  const { role } = useBoardAccess()
  const [status, setStatus] = useState('')
  const client = useQueryClient()
  const [peers, setPeers] = useState<Peer[]>([])
  const snapshot = useEffectEvent((pointer: Vec | null) => ({
    cursor: pointer && screenToWorld(viewport, pointer),
    selected: Array.from(selected).slice(0, presenceLimit),
    moving: Array.from(drag.read()).slice(0, presenceLimit).map(([id, pos]) => ({ id, ...pos })),
  }))

  useEffect(() => {
    if (!container.current || typeof EventSource === 'undefined') return
    const element = container.current
    const url = '/api/events?board=' + encodeURIComponent(board)
    let stream: EventSource
    let stopped = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let recovering = false
    const online = new Map<string, Peer>()
    let pointer: Vec | null = null
    let token = ''
    let previous = ''
    let sending = false
    const pending = new Set<Table>()
    let flush: ReturnType<typeof setTimeout> | undefined
    function refresh(table: Table) {
      pending.add(table)
      flush ??= setTimeout(async () => {
        const dirty = [...pending]
        pending.clear()
        flush = undefined
        try {
          await Promise.all(dirty.map(async name => {
            await waitForWrites(board, name)
            if (!stopped) await client.invalidateQueries(
              { queryKey: [name, board], exact: true }, { throwOnError: true },
            )
          }))
          if (!stopped && recovering && token && dirty.length === tables.length) {
            setStatus('')
            recovering = false
          }
        } catch {
          if (!stopped) reconnect()
        }
      }, 60)
    }
    function connect() {
      stream = new EventSource(url)
      stream.onmessage = receive
      stream.onerror = reconnect
    }
    function receive(event: MessageEvent) {
      const message: Notice = JSON.parse(event.data)
      if (message.kind === 'denied') {
        stopped = true
        stream.close()
        window.location.replace('/boards')
        return
      }
      if (message.kind === 'changed') {
        if (!message.source || message.source !== tabId) refresh(message.table)
        return
      }
      if (message.kind === 'ready') {
        if (message.role !== role) {
          stream.close()
          window.location.reload()
          return
        }
        if (recovering) setStatus('Reconnected. Refreshing the board…')
        token = message.token
        online.clear()
        for (const peer of message.peers) online.set(peer.id, peer)
        // Cover changes between the loader snapshot and opening or resuming the stream.
        tables.forEach(refresh)
        previous = ''
      } else if (message.kind === 'left') {
        online.delete(message.id)
      } else {
        if (!online.has(message.peer.id)) previous = ''
        online.set(message.peer.id, message.peer)
      }
      setPeers([...online.values()])
    }
    function reconnect() {
      if (stopped || retry) return
      stream.close()
      recovering = true
      setStatus('Live updates paused. Reconnecting…')
      retry = setTimeout(() => {
        retry = undefined
        connect()
      }, 2500)
      token = ''
      online.clear()
      setPeers([])
    }
    connect()
    function move(e: PointerEvent) {
      const rect = element.getBoundingClientRect()
      pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }
    function leave() { pointer = null }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerleave', leave)
    const timer = setInterval(async () => {
      if (!token || !online.size || sending) return
      const body = JSON.stringify(snapshot(pointer))
      if (body === previous) return
      previous = body
      sending = true
      try {
        const response = await fetch(url, {
          method: 'POST', body, headers: { 'Content-Type': 'application/json', 'x-presence-token': token },
        })
        if (!response.ok) previous = ''
      } catch { previous = '' } finally { sending = false }
    }, 100)
    return () => {
      stopped = true
      clearTimeout(retry)
      clearInterval(timer)
      clearTimeout(flush)
      stream.close()
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerleave', leave)
    }
  }, [board, client, container, role])

  return <>
    {status && container.current?.parentElement && createPortal(
      <div role="status" className="absolute top-3 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-background px-3 py-2 text-sm shadow">
        {status}
      </div>, container.current.parentElement,
    )}
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-50">
    {peers.map(peer => {
      const color = 'hsl(' + (parseInt(peer.id.slice(0, 4), 16) % 360) + ' 70% 46%)'
      const moving = new Map(peer.moving.map(p => [p.id, p]))
      return <div key={peer.id} style={{ color }}>
        {[...new Set([...peer.selected, ...moving.keys()])].map(id => {
          const rect = getRect(id)
          if (!rect) return null
          const pos = moving.get(id) ?? rect
          return <div key={id} className="absolute rounded-xl border-2" style={{
            left: pos.x, top: pos.y, width: rect.width, height: rect.height,
            borderStyle: moving.has(id) ? 'dashed' : 'solid',
          }} />
        })}
        {peer.cursor && <div className="absolute origin-top-left" style={{
          left: peer.cursor.x, top: peer.cursor.y, transform: 'scale(' + 1 / viewport.scale + ')',
        }}>
          <svg width="18" height="22" viewBox="0 0 18 22"><path d="M1 1L17 15H8L3 21Z" fill="currentColor" stroke="white" /></svg>
          <span className="ml-3 whitespace-nowrap rounded px-2 py-1 text-xs text-white" style={{ background: color }}>{peer.name}</span>
        </div>}
      </div>
    })}
    </div>
  </>
}
