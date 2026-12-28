# Notifications

Surmai tells people about things that happen while they are not looking:

| What                                                                          | Who hears about it                                   |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| An invitation to a trip                                                       | The person invited, when they have an account        |
| An invitation accepted or declined                                            | Whoever sent it                                      |
| Bookings imported from an email, not matched to a trip, or not saved          | Whoever sent the email                               |
| An email that has not been readable for an hour, or that has no booking in it | Whoever sent it, when the mailbox is for bookings    |
| A change to a flight, once that is [turned on](#flights)                      | The travelers on the flight, or everyone on the trip |
| An announcement                                                               | Everyone                                             |

They are all under the bell. When the administrator allows it, people can also get them on their phones and computers
with Surmai closed.

A mailbox counts as being for bookings when a filter address is set in the import settings, or when no Surmai user has
the mailbox's own address. In someone's personal inbox, most emails are not bookings, and nobody is told about those.

## On phones and computers

This is **off** by default.

1. Sign in as the administrator, open **Site Settings → Notifications** and turn on **Notifications on phones and
   computers**.
2. Each user then opens **Profile → Notifications** on each device they want them on, turns on **Notifications on this
   device**, and picks what they are about. **Send a test** shows whether they arrive.

It needs:

- **HTTPS.** Browsers do not allow notifications without it. Set the **Application URL** in the mail settings to the
  site's https address as well: push services are given it as the contact for your server.
- On an **iPhone or iPad**, iOS 16.4 or later and Surmai added to the Home Screen. A Safari tab cannot get them.
- A server that can reach the internet. It does not have to be reachable from it.

## Flights

Surmai can follow flights and tell people about:

- the gate, once it is known in the last 4 hours before the flight, and when it changes
- another terminal than before
- a delay of 15 minutes or more, when that changes, and when the flight is back on time
- a cancellation, or a flight that is diverted
- the baggage claim, after landing

Each notification says where the flight stands as a whole and takes the place of the one before it. Times are on the
clock at the airport.

It goes to the travelers chosen for the flight who have a Surmai account. When there are none, or nobody was chosen, it
goes to everyone on the trip who has one. A traveler has an account when it uses the email of their traveler profile.

This is **off** by default, because it uses paid lookups. To turn it on, you need a
[FlightAware AeroAPI](https://www.flightaware.com/commercial/aeroapi/) key:

1. In **Site Settings → Flights**, choose flightaware.com as the flight provider and enter the key.
2. Turn on **Tell people when their flight changes** and set the **Budget a month**.
3. In **Site Settings → Notifications**, turn on **Notifications on phones and computers**.

Surmai looks a flight up every hour from 24 hours before it leaves, every 10 minutes in the last 4 hours, and a few
times around its landing. That is about 40 lookups for a flight on time, and more for one that is late. People on the
same flight share them. Flights are only followed for people who get flight notifications on at least one device.

On a trip page, a flight in the air also shows its position. Surmai asks for that at most every 5 minutes, and only
while someone has the trip open.

**Budget a month** covers every request to FlightAware: these, the ones for trip pages, and the airports of a flight
number typed into a form. A status or a route counts as $0.005 and a position as $0.01, the prices of December 2026. When
the next request would go over the budget, Surmai makes none until the next month (UTC) and says so in the server's log.
The default is $4. Set a budget at FlightAware as well: Surmai only knows its own requests. It makes no more than 10 a
minute, and waits when FlightAware says that there were too many.

While FlightAware is the provider, everything about a flight comes from it, with no other source mixed in: the terms of
its personal license forbid that. When it has no answer, the trip shows the last known status with its time. Its answers
are kept in memory for up to 48 hours. What people were told about a flight, such as its gate, is kept for 14 days.

The key stays on the server: no browser gets it back, not even the administrator's.

FlightAware gets the flight number and the date, not who is on the flight.

## What leaves your server

A notification goes through the push service of the browser's maker: Google for Chrome and most Android browsers, Apple,
Mozilla or Microsoft. It is encrypted for the one device it is for, so the service cannot read it. It does see that your
server sent something to a device, and when.

Notifications show on a locked screen, so they have names of people and trips in them, but no confirmation codes and no
subjects of emails. Those are only in the app.

Signing out of a device, or changing your password or email, stops notifications on it.

## For administrators

- The keys that sign the messages are made the first time they are needed and kept in the `push_identity` record of the
  `surmai_settings` collection. A backup of the database has them. Without them, everyone has to turn notifications on
  again; the app does that by itself the next time each person opens it.
- The server only sends to the push services above, because the address comes from the browser. To allow another one,
  such as a UnifiedPush server, add its origin to `extraServices` in the `push_notifications` record of
  `surmai_settings`: `{"enabled": true, "extraServices": ["https://push.example.com"]}`.
- A message the push service cannot take is tried twice more within about a minute. The notification is under the bell
  either way.
