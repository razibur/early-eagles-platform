"use client"

import { useId } from "react"

import { describeSession } from "@/lib/sessions/next-session"
import { feeToCents, VENUE_MAX, type SessionFormValues } from "@/lib/sessions/session-form"

// The session form's fields (P1-037): day, start time, venue, fee, and a line
// showing the fixture as the home card will print it. Shared by the composer
// (post a session) and the roll call's editor (change the next one).

export function SessionFields({ values, onChange }: { values: SessionFormValues; onChange: (values: SessionFormValues) => void }) {
  const ids = { date: useId(), time: useId(), venue: useId(), fee: useId() }
  const set = (key: keyof SessionFormValues) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...values, [key]: e.target.value })

  const cents = feeToCents(values.fee)
  const preview =
    /^\d{4}-\d{2}-\d{2}$/.test(values.date) && /^\d{2}:\d{2}$/.test(values.startTime)
      ? describeSession({ date: values.date, startTime: values.startTime, feeCents: cents ?? 0 })
      : null

  const field =
    "min-h-11 w-full rounded-md bg-background px-3 text-foreground ring-1 ring-rule placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.date} className="label text-muted-foreground">
          Day
        </label>
        <input id={ids.date} type="date" value={values.date} onChange={set("date")} required className={`${field} figures`} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.time} className="label text-muted-foreground">
          Starts
        </label>
        <input id={ids.time} type="time" value={values.startTime} onChange={set("startTime")} required step={300} className={`${field} figures`} />
      </div>
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <label htmlFor={ids.venue} className="label text-muted-foreground">
          Venue
        </label>
        <input
          id={ids.venue}
          value={values.venue}
          onChange={set("venue")}
          maxLength={VENUE_MAX}
          required
          autoComplete="off"
          placeholder="Eastside Rec Center, courts 1–4"
          className={`${field} font-semibold`}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.fee} className="label text-muted-foreground">
          Fee (0 for free)
        </label>
        <div className="relative">
          <span aria-hidden className="display pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-lg text-muted-foreground">
            $
          </span>
          <input id={ids.fee} value={values.fee} onChange={set("fee")} inputMode="decimal" autoComplete="off" required className={`${field} figures pl-7`} />
        </div>
      </div>

      {/* The fixture as the home card will set it: a check before sending */}
      <div aria-hidden className="flex items-end">
        {preview && (
          <p className="w-full rounded-md border border-dashed border-rule px-3 py-2.5 text-sm text-muted-foreground">
            <span className="label mr-2 text-primary">Reads</span>
            <span className="font-semibold text-foreground">
              {preview.weekday}, {preview.month} {preview.day}
            </span>{" "}
            · {preview.time}
            {cents !== null && ` · ${preview.fee}`}
          </p>
        )}
      </div>
    </>
  )
}

export const primaryButton =
  "min-h-11 rounded-md bg-primary px-6 text-sm font-bold uppercase tracking-[0.12em] text-primary-foreground transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70"
