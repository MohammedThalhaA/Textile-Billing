# Menswear billing

Billing software for readymade menswear shops: counter, returns and exchange, products and stock, purchases, wholesale,
customers, offers, cash and day closing, reports. It runs in the browser, on the computer at the counter and on
phones. Every shop gets its own copy with its own database.

- [Start it on your own computer](#start-it-on-your-own-computer)
- [Phones in the same Wi-Fi](#phones-in-the-same-wi-fi)
- [In the cloud, one copy for each shop](#in-the-cloud-one-copy-for-each-shop)
- [First day in a shop](#first-day-in-a-shop)
- [Backup](#backup)
- [A new version](#a-new-version)
- [The owner forgot the password](#the-owner-forgot-the-password)
- [Reading bill photos](#reading-bill-photos)
- [For developers](#for-developers)

## Start it on your own computer

You need [Node.js](https://nodejs.org) 20.9 or newer.

**On Windows, double-click `Start billing.cmd`.** The first time it gets everything ready, which takes some minutes. After that it
starts at once and opens the browser. Keep its window open while you work; closing it stops the software.

With the keyboard, or on another system, once in this folder:

```
npm install
npm run build
```

Then, every time:

```
npm start
```

Open http://localhost:4310. The first visit asks for the name of the shop and for the owner. You can put in sample products
there to try things out.

No database has to be installed. The data lies in the folder `ff-billing\data` in the home folder of the Windows user, for
example `C:\Users\Name\ff-billing\data`. It is not in this folder on purpose: OneDrive must not copy a database while it is in
use. Another place can be given as `DATA_DIR`.

Only one program at a time can use this data. When you start a second one, it says so and the first one goes on.

To stop it, close the window where it runs, or press Ctrl C there.

When PowerShell says that running scripts is disabled, write `npm.cmd` instead of `npm`.

## Phones in the same Wi-Fi

1. The software runs on the computer.
2. Run `ipconfig` there and look for the "IPv4 Address", for example 192.168.1.20.
3. On the phone, open `http://192.168.1.20:4310`.
4. When Windows Firewall asks, allow Node.js in private networks.

Bills, stock and reports work this way. **Scanning with the phone's camera does not:** browsers open the camera only on an
`https` address, so it works with the copy in the cloud. In the Wi-Fi, type the article or use a Bluetooth scanner.

## In the cloud, one copy for each shop

Each shop needs two things, best in the region nearest to it, because every click goes there and back:

1. **A PostgreSQL database.** Any provider will do. Copy its address (`postgres://…`).
2. **A host that runs Next.js** with Node.js 20.9 or newer. Many do the rest by themselves. Where you have to write the commands
   yourself: build with `npm install && npm run build`, start with `npx next start`, which uses the `PORT` of the host.

Fill in these settings at the host. [.env.example](.env.example) lists all of them.

| Setting | What to write |
| --- | --- |
| `DATABASE_URL` | The address of the database of this shop |
| `SETUP_CODE` | A code of your own. The first visit asks for it, so that no stranger can open the shop before you do |
| `DATABASE_POOL` | Only for hosts that start many small copies of the program: `3`. Otherwise leave it out |

Open the address, enter the setup code, the shop and the owner. The tables are made by themselves.

**On Vercel** a deployment only knows the settings that were there when it was made. After adding or changing one, open
*Deployments*, the newest one, *Redeploy*. The settings have to be ticked for *Production*.

**The next shop** is the same code with another database and another address. Never let two shops share one database. Several
branches of the same shop belong into one copy: the owner adds them in *Users → Branches and counters*.

The address has to begin with `https`. Then the camera of the phone works as a scanner, and the software can be put on the home
screen like an app.

## First day in a shop

1. *Settings*: address, phone, days for an exchange, rules at the counter, points, salespeople. *Bill design*: logo, paper and what
   stands on the bill. *Payments, WhatsApp, devices*: UPI ID for the QR code. *Modules*: switch off what the shop does not need.
2. *Users*: every person gets a PIN. On the counter computer, sign in once as the owner with "Staff may use their PIN on this
   device" switched on. An own password is changed with a click on the own name, at the bottom of the side dashboard.
3. *Products → Import*: the product list from Excel or CSV, also one that was exported from another billing software. It shows
   every row before anything is saved, and an import can be taken back.
4. *Price Tags*: print one to try, then all.
5. *POS Counter*: open the shift with the cash in the drawer, scan, F9.

Keys at the counter: F2 find an item, F3 customer, F4 discount, F6 return, F8 hold, F9 save and print.

## Backup

- **Everything in one Excel file:** *Settings → Payments, WhatsApp, devices → Download everything*. Only the owner can do it.
  Passwords, PINs and photos are not in the file. It is good for reading and for moving to other software; it cannot be loaded
  back as it is.
- **On your own computer:** stop the software and copy the folder `ff-billing`. To go back to that day, stop the software and put
  the copy in its place.
- **In the cloud:** switch on the daily backups of the database provider. That is the copy a shop is brought back from.

## A new version

Make a backup first. Then replace the files in this folder and run `npm install`, `npm run build` and `npm start`. In the cloud,
send the new version to the copy of each shop. The database is brought up to date by itself, and the data stays.

## The owner forgot the password

If the owner still has a PIN and a device where the PIN works, signing in there is enough: *Users*, choose the owner, new password.

Otherwise, whoever runs the software opens a way back:

1. Set `RESET_CODE` to a code of at least 8 characters and restart. On your own computer, write it into a file named `.env` in
   this folder: `RESET_CODE=…`
2. Open `/login?forgot=1`. Enter the code, the username of the owner and a new password.
3. **Take `RESET_CODE` out again** and restart. Whoever knows the code could change the password as long as it is there.

All devices of the owner are signed out by this. The change is written down and stands in *Day Closing → Checks* of that day.

## Reading bill photos

The module *Read a bill photo* reads the photo or PDF of a supplier's bill and fills in the purchase. It is switched off in a new
shop. It uses Claude, the AI of Anthropic, which costs a little for each bill and needs its own access:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

In the cloud, put `ANTHROPIC_API_KEY` into the secret settings of the host. Then switch the module on in *Settings → Modules*.

- The photo is sent to Anthropic. The model used, Claude Opus 5.6, needs an organization whose data is kept for 30 days.
- When the model declines a photo, another Claude model is asked by itself.
- Nothing is saved before a person has compared the list with the photo.

Everything else works without it.

## For developers

Next.js 16, React 19, TypeScript, Drizzle and PostgreSQL. On your own computer the database is PGlite, which is PostgreSQL inside
Node.js, so both ways use the same tables and the same commands.

```
npm run dev      # http://localhost:4310, shows changes at once
npm run check    # types
npm test         # tests, each with a fresh database in memory
```

| Folder | What is in it |
| --- | --- |
| `src/app` | The pages. `(shop)` is everything behind the sign-in |
| `src/server` | What the shop does: selling, buying, stock, cash. Every change goes through `save()` in `core.ts` |
| `src/lib` | Rules without a database: how a bill is counted, offers, import, money and dates |
| `src/ui`, `src/styles` | The parts of the screens. `styles/kit` is the Freelance Factory look |
| `src/db`, `drizzle` | The tables, and the steps that build them. After a change in `schema.ts`: `npx drizzle-kit generate` |
| `tests` | Tests |

Money is kept in whole paise, days as `2026-12-31` in Indian time, and stock changes only through `moveStock()`.
