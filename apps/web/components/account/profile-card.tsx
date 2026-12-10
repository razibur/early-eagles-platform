"use client"

import { useQuery } from "@tanstack/react-query"

import { useApiFetch } from "@/components/providers/api-provider"
import { Skeleton, SkeletonBlock } from "@/components/ui/skeleton"
import { initials } from "@/lib/people/initials"
import { profileOf } from "@/lib/roster/members"

// Your name and photo as the club holds them (P1-021): the entry other members
// see on the roster, from GET /members. They come from your Clerk account, so
// `edit` (the Clerk profile button, absent in a build without Clerk) is where
// they change. If /me fails, AccountPanel below already says why, so the card
// stays out of the way.

type Me = { userId: string }

export function ProfileCard({ edit }: { edit?: React.ReactNode }) {
  const apiFetch = useApiFetch()
  const me = useQuery({ queryKey: ["me"], queryFn: () => apiFetch<Me>("/me"), retry: false })
  const members = useQuery({ queryKey: ["members"], queryFn: () => apiFetch<unknown>("/members"), retry: false, enabled: me.isSuccess })

  if (me.isError) return null
  if (me.isPending || members.isPending) {
    return (
      <Skeleton label="Loading your profile" className="mt-10">
        <SkeletonBlock className="h-36 w-full rounded-lg bg-card ring-1 ring-rule" />
      </Skeleton>
    )
  }

  const profile = members.isSuccess ? profileOf(members.data, me.data.userId) : null
  const name = profile?.displayName ?? null

  return (
    <section aria-label="Your profile" className="mt-10 flex flex-col gap-6 rounded-lg bg-card p-5 ring-1 ring-rule sm:flex-row sm:items-center md:p-8">
      <Portrait name={name} imageUrl={profile?.imageUrl ?? null} />
      <div className="min-w-0 flex-1">
        <span className="label text-muted-foreground">On the roster as</span>
        {profile ? (
          <p className={name ? "display mt-2 break-words text-4xl text-foreground md:text-5xl" : "mt-2 text-xl italic text-muted-foreground"}>
            {name ?? "Unnamed member"}
          </p>
        ) : (
          <p className="mt-2 text-muted-foreground">Your name and photo show here once you&apos;re on this club&apos;s roster.</p>
        )}
        <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted-foreground">
          Your name and photo come from your sign-in account. Change them there and the club picks them up in a minute or so.
        </p>
        <div className="mt-5">{edit ?? <span className="text-sm text-muted-foreground">Editing isn&apos;t available in this build.</span>}</div>
      </div>
    </section>
  )
}

function Portrait({ name, imageUrl }: { name: string | null; imageUrl: string | null }) {
  const frame = "flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted ring-1 ring-rule md:size-28"
  if (imageUrl) {
    return (
      <span className={frame}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Clerk serves sized avatars from its own CDN; next/image would need a remote pattern for no gain */}
        <img src={imageUrl} alt="Your photo" width={112} height={112} referrerPolicy="no-referrer" className="size-full object-cover" />
      </span>
    )
  }
  return (
    <span aria-hidden className={frame}>
      <span className="display text-4xl text-muted-foreground">{name ? initials(name) : "?"}</span>
    </span>
  )
}
