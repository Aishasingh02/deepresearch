"use client";

import * as React from "react";
import { api } from "@/lib/client/api";
import { ACTIVE_STATUSES, type DraftMessage, type EventDTO, type SessionDetailDTO } from "@/types/research";

/**
 * Follows a session over SSE. Events fill the activity log and trigger a
 * snapshot refresh, so every panel reflects what is actually stored.
 */
export function useResearchStream(initial: SessionDetailDTO) {
  const [session, setSession] = React.useState(initial);
  const [events, setEvents] = React.useState<EventDTO[]>([]);
  const [draft, setDraft] = React.useState("");
  const [reconnecting, setReconnecting] = React.useState(false);
  const [generation, setGeneration] = React.useState(0);
  const lastSeq = React.useRef(0);
  const id = initial.id;

  React.useEffect(() => {
    let disposed = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let draftTimer: ReturnType<typeof setTimeout> | undefined;
    let draftText = "";
    let requested = 0;

    const refresh = async () => {
      refreshTimer = undefined;
      const request = ++requested;
      try {
        const data = await api<{ session: SessionDetailDTO }>(`/api/research/${id}`);
        // A slow, older response must not overwrite a newer one.
        if (!disposed && request === requested) setSession(data.session);
      } catch {
        // The next event or reconnect will try again.
      }
    };
    const scheduleRefresh = () => {
      refreshTimer ??= setTimeout(refresh, 350);
    };

    const source = new EventSource(`/api/research/${id}/events?after=${lastSeq.current}`);
    source.onopen = () => setReconnecting(false);
    source.onerror = () => setReconnecting(source.readyState === EventSource.CONNECTING);

    source.addEventListener("research", (message) => {
      const event = JSON.parse((message as MessageEvent).data) as EventDTO;
      if (event.seq <= lastSeq.current) return;
      lastSeq.current = event.seq;
      setEvents((current) => [...current, event]);
      scheduleRefresh();
    });

    source.addEventListener("draft", (message) => {
      const update = JSON.parse((message as MessageEvent).data) as DraftMessage;
      if (update.type === "reset") draftText = "";
      else if (update.type === "snapshot") draftText = update.text;
      else draftText += update.text;
      // Re-rendering Markdown on every token would stall the page.
      draftTimer ??= setTimeout(() => {
        draftTimer = undefined;
        setDraft(draftText);
      }, 150);
    });

    source.addEventListener("end", () => {
      source.close();
      setReconnecting(false);
      void refresh();
    });

    return () => {
      disposed = true;
      source.close();
      clearTimeout(refreshTimer);
      clearTimeout(draftTimer);
    };
  }, [id, generation]);

  /** Call after starting or resuming to follow the new run. */
  const reconnect = React.useCallback(async () => {
    setDraft("");
    const data = await api<{ session: SessionDetailDTO }>(`/api/research/${id}`);
    setSession(data.session);
    setGeneration((g) => g + 1);
  }, [id]);

  return { session, events, draft, reconnecting, reconnect, active: ACTIVE_STATUSES.includes(session.status) };
}
