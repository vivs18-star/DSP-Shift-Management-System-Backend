# Queued clock-in (2:1, 1:1 and 3:1 clients)

How a DSP gets queued when a client is already fully staffed, and how they are clocked in automatically. This is the backend side of the "Queued Shift" screen (issue #638). It ties in with the 2:1 care ticket: the client's 2:1 toggle sets how many DSPs can be clocked in at once, and the queue holds anyone beyond that.

## Capacity

The client's care toggles set how many DSPs can be clocked in (`RUNNING`) with that client at the same time (`maxConcurrentSlotsForClient`):

| Client setting | DSPs clocked in at once | Who gets queued |
| --- | --- | --- |
| 1:1 (both toggles off) | 1 | the 2nd DSP |
| 2:1 (`allowTwoToOneCare`) | 2 | the 3rd DSP |
| 3:1 (`allowThreeToOneCare`) | 3 | the 4th DSP |

## States for the DSP over capacity

```text
             clock-in attempt
                    │
      slots free? ──┴── no ──► PENDING_CLOCKIN  (queuePosition = n)
          │                        │      │
         yes                       │      └── Leave Queue ──► CANCELLED (soft-deleted, no time record)
          │                        │
          ▼                        ▼  an active DSP clocks out / is cancelled / is deleted
       RUNNING ◄──── head of queue promoted automatically (queuePosition cleared)
          │
          ▼
      COMPLETED
```

Example, 2:1 client with Test DSP 1 and Test DSP 2 clocked in:

1. Test DSP 3 clocks in. Both slots are taken, so the shift is saved as `PENDING_CLOCKIN` with `queuePosition = 1`. Test DSP 3 gets a "Queued for Client" notification.
2. Test DSP 1 clocks out. In the same request the server fills the free slot from the queue: Test DSP 3's shift becomes `RUNNING`, `activatedAt` is set and `queuePosition` is cleared. Test DSP 3 gets a "Clock-in Activated" notification and is no longer in the queue.
3. If Test DSP 3 taps **Leave Queue** before that, the pending shift is cancelled and soft-deleted. No time, hours or billing record is created, and anyone behind moves up one place.

## Rules

- **Capacity check under a lock.** Clock-in locks the client row and its running visits (`resolveClockInExclusivity`) before counting, so two DSPs clocking in at once cannot both take the last slot.
- **First come, first served.** The queue is ordered by the clock-in attempt time (`startedAt`), then by creation time. Positions are renumbered 1..n from that order whenever someone is promoted, leaves the queue or is deleted, so gaps never appear.
- **Promotion.** After a clock-out (online update, offline sync, cancel or delete), `activateQueuedVisits` promotes the head of the queue until the client is full again. Each promotion runs in its own transaction with the DSP lock and then the client lock (the same order as clock-in), and checks again that the visit is still `PENDING_CLOCKIN` and the slot is still free. Two clock-outs at once cannot promote the same DSP twice or go over the ratio.
- **A queued DSP who cannot start yet is skipped**, for example because they are now clocked in with another client. They keep their place, and the next DSP is promoted.
- **Clock-in time.** A promoted shift keeps its original `startedAt`, the time the DSP tried to clock in. `activatedAt` records when it actually became `RUNNING`. The difference is the waiting time shown in the pending hours report.
- **Notifications.** The queued DSP is told their position, the promoted DSP gets "Clock-in Activated", and DSPs still waiting get "Queue Position Updated". Admins are not notified of automatic promotions. They see queued DSPs in `GET /visit/queue/:clientId` and the pending hours report.

## Endpoints

| Endpoint | Use |
| --- | --- |
| `POST /visit` or `PUT /visit/:id` with `status: RUNNING` | Clock in. The response has `status: PENDING_CLOCKIN` and `queuePosition` when the DSP is queued. |
| `GET /visit/queue/:clientId` | Data for the Queued Shift screen: `clientName`, `queue[]` (`visitId`, `dspId`, `dspName`, `queuePosition`, `waitingSince`), `activeVisits[]` (the DSPs "currently with" the client), `activeCount`, `maxSlots`. |
| `POST /visit/:id/leave-queue` | Leave Queue. Only for a shift still in `PENDING_CLOCKIN`. A DSP can only leave their own place. Returns 400 if the shift was already promoted. |

## Tests

- `src/modules/visit/visit-staffing-cap.spec.ts`: capacity per client setting.
- `src/modules/visit/visit-queue.spec.ts`: Leave Queue and renumbering.
- `test/shift-queue.e2e-spec.ts`: against a throwaway Postgres DB. Covers the 2:1 queue and promotion, the 1:1 queue, first-come order, Leave Queue and simultaneous clock-outs.
  Run: `npm run test:e2e -- --testPathPatterns=shift-queue --runInBand --forceExit`
