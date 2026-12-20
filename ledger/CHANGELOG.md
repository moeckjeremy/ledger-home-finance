# Changelog

## 0.2.14

- Added, in beta: Ledger in Spanish and French. Each device follows its own language, or choose one in Settings, Language. Emails and PDFs stay in English.
- Added: share money with someone you don't file taxes with. On Accounts, under net worth, choose Add a person, then mark each account as yours, theirs or shared.
- Fixed: an open page now shows new figures, such as a bank update, when you come back to it or within a couple of minutes while it's on screen.
- Added: small motions. A check draws beside “Added”, a paid bill on Recurring shows a check, buttons fade between words (Copy, Copied), and on a computer or iPad a row's ⋯ menu grows from its button. They stay still if the device is set to reduce motion.
- Fixed: on a phone, the message after you add a purchase no longer runs off the right edge.
- Added: the larger Home Screen widget now shows the bills still due before payday, under what's in checking.
- Fixed: on a phone, “Show me” for card credits now lands on the card itself; its ⋯ menu has Card credits.
- The Dashboard's forecast card is now called the Ledger forecast everywhere in Ledger.
- Fixed: the net worth chart on Accounts has evenly spaced marks with zero among them, and a negative amount on a chart puts its minus sign before the currency symbol.
- Added: a tap-to-pay purchase waiting for its amount can now be left for your bank to add, on a card your bank connection updates.
- Fixed: before a free trial starts or after it ends, you can still download your whole Ledger, disconnect, remove saved keys and passwords, and switch off email, AI and logo lookups.
- The password reset command now also removes the first sign-in's passkeys, in case one is on a lost device. Other people's passkeys stay.
- Security: closed a way another web page could make changes in Ledger.
- Fixed: wrong tap-to-pay keys sent from one place no longer hold up tap to pay on every phone.
- Fixed: a change listed for you to enter again now shows what you'd entered, like a goal's target and date or the category you chose.
- One Ledger on several devices: when a device catches up with your others, what you changed on it before then is listed for you to check and enter again, not carried over. Removals aren't applied either.
- The first time a device catches up after this update, anything it hadn't sent yet under the earlier version is listed to make again, not carried over. Opening Ledger online on each device before updating avoids this.
- A Ledger brought in from a file that used another AI now pauses AI until you choose, instead of switching to Claude on this Ledger's key. Settings shows "AI is paused" and lets you choose what's next.
- A Ledger brought in from another Ledger's file no longer changes where this Ledger's alerts and summary email go.
- Fixed: a Ledger moved into the iPhone, iPad or Mac app could start reading your bank on the server again after an older backup was brought in there. Now only "Use it here again" does that.
- Fixed: a bank update, lookup or scheduled email still running when you brought in a Ledger or pressed Undo could act on the Ledger now in place. It now stops and does nothing.
- Fixed: switching shop logos off now stops a search already running; unfinished shops wait until logos are on again.
- Fixed: bringing in a backup of this same Ledger no longer erases a key or password you typed after the backup was made.
- Fixed: Ledger no longer removes your own files in its data folder that share a name pattern with its own.
- Fixed: "Restore from a Backup File…" in Settings, Backups, opened nothing. It opens the file picker again.
- The class goal card now shows what you've earned so far this month: your verified classes plus the participation incentive they've earned.
- Fixed: a change made just as your device closed Ledger could stay on that device and never reach your others. Every change is now noted the moment it's saved.
- Fixed: with monthly pay, the forecast now reaches payday, so late-month bills count in "Left before payday". Regular transfers now say where they go: a card, a loan, savings or investments.
- Fixed: card credits now count statement credits from your bank connection, not only ones you type in.
- Fixed: a category or note you add to a pending purchase now stays when your bank posts it.
- Fixed: when two of your devices change Ledger at once, a change Ledger can't match for certain is now held and shown to you, never put on the wrong item. Closing the app partway no longer loses a change or applies it twice.
- Fixed: a server copy moved to the Ledger app no longer checks the bank on Check again or Sync now. Choose “Use it here again” first.
- Fixed: Undo can no longer bring a removed item into a different Ledger you brought in meanwhile.
- Fixed: bringing in a whole Ledger from an older version now updates it as it comes in. A file from a newer version is refused before anything changes, so update this Ledger first.
- Fixed: a bill paid a few days early, like rent paid on the 25th for the 1st, is no longer counted again on its due day in the forecast.
- Fixed: "Pay from 2 paychecks earlier, every time" could keep By paycheck from opening. A bill is never moved onto a paycheck you've already received.
- Storage: Ledger now keeps an index of each purchase's category, so keeping categories private from the AI stays quick on a phone. As with any change to how data is stored, make a backup before updating.
- Categories you keep private are now left out of everything Ledger writes for an AI, including category suggestions and icons, and so are shops with half or more of their purchases in them. A receipt photo is still sent as it is.
- Fixed: the amounts in "Where the money went" could add up to a dollar off the total. Now they match.
- Fixed: a bill due on the 29th, 30th or 31st now falls on the last day of shorter months, instead of skipping into the next month. Dates that don't exist, like February 30, can no longer be entered.
- Fixed: bills in a category you keep private from the AI were still listed in the forecast the CFO reads. They're left out now, but still counted in its balances, so the CFO's figures match your forecast.
- Fixed: a small deposit from your employer, like a reimbursement, no longer counts as your paycheck or lowers the paycheck the forecast expects. A paycheck split into two deposits still counts.
- Fixed: a pay stub from an earlier year no longer adds to this year's wages on Taxes.
- Fixed: a bill due on the 31st now counts in February's spending pace, and a bill estimated from its history keeps its month-end date.
- Fixed: a purchase you typed in that the bank hasn't shown after 10 days no longer keeps a later bill out of the forecast.
- Fixed: with another currency, the dashboard's net worth change could show the wrong number in some languages. Amounts now round the same way everywhere.
- Fixed: a goal with a little left to save no longer shows 100%.
- Fixed: the debt chart now runs all the way to the payoff date.
- Fixed: shop names and notes now open as plain text in a spreadsheet, and Ledger's own export brings back in unchanged.
- Fixed: after an overdrawn month, the statement check now starts below zero, where the last statement ended.
- Home Assistant: the forecast sensor now uses your household's currency, not always US dollars.
- Fixed: a purchase or deposit you type in for a later date no longer changes today's checking balance. The forecast counts it on that day.
- Fixed: one charge now pays only one bill in the forecast, and a bill you moved to a later day stays due until that day.
- Fixed: changing one week's amount on a weekly bill now changes only that week.
- Fixed: with two or more checking accounts, a pending charge on one no longer hides a purchase you typed in on another.
- Fixed: when a bill and your paycheck land on the same day, the forecast now takes the bill out first, and the dashboard says when that day alone makes things tight.
- Fixed: a purchase you typed in now matches the bank's only when it's clearly the same one, and keeps the name you gave it. A dinner that cost the same as a bill is no longer taken for that bill.
- Fixed: card credits no longer count a transfer as a credit used, and a budget spent to the exact cent no longer shows as over.
- Security: tightened how Ledger fetches from your bank, calendars and logo services, what it sends back, and what a Ledger brought in from a file can switch on. A Ledger brought in now arrives with AI, email, calendars and logos off, and says which. Delete everything now removes every file. In the apps, changes waiting to sync no longer hold passwords or keys.
- Home Assistant: Ledger's page now opens only inside Home Assistant, never embedded in another site.
- Passkeys now sign in only the person who added them. Each person sees their own, and the first sign-in can see and remove any. On a Ledger shared with others, older passkeys are removed: add yours again in Settings.
- A Ledger brought in from another Ledger's file no longer brings its saved keys and passwords. This Ledger keeps its own.
- With shop logos switched off, Ledger no longer asks the AI to find logos either.
- The summary email's subject no longer shows a figure, so nothing shows on a lock screen or in a shared inbox.
- Docker: setup now shows the two things on from the start, shop logos and the daily update check, each with its switch.
- If you sign in to Ledger with a password or passkey (Docker or Home Assistant), each device signs in once more after this update, for your security.
- Fixed: a paycheck set to "Average of recent deposits" now counts as payday, so "Left before payday" runs up to it.
- Fixed: an account named "Rewards Checking" is now read as a checking account, not a card.
- Fixed: a statement could be imported into a home, a vehicle or an insurance policy. Those hold a value, not purchases, so they no longer take one.
- Fixed: two rounding slips: purchase and deposit amounts under half a cent were saved as $0.00, and side gig mileage in the tax estimate could differ from the expense report by a cent.
- Fixed: on the 29th to the 31st, the debt page's "since six months ago" could compare against the wrong month.
- Security: tightened what Ledger shows and accepts before you sign in.
- The password reset command for a self-hosted copy now gives you a new password to sign in with instead of removing it, so Ledger is never left without one.

## 0.2.13

- Card credits and Recurring: "That wasn't it" no longer carries over to a new purchase after the old one is removed.
- One main button on each step: the setup guide's budgets and AI steps, and zero-based budgets.
- The CFO's look-around and debt graphs show an outline while they load, instead of a blank space.
- Budgets: with nothing budgeted yet, Spent says so instead of showing a huge percent.
- The tour now ends with what you can do next and one button to your dashboard. On a phone, its buttons stack with the main one on top.
- After you add a purchase, Ledger shows what's left in its budget ("Added $42.00 at Farmers market · Groceries has $118 left"), or how much over, in amber.

## 0.2.12

- Card credits (Accounts): add the statement credits that come with a credit card, and Ledger shows what's left of each before it runs out, matched with the credits the bank puts on the card, and the year's credits beside the annual fee. Within two weeks of a credit ending with money left, Needs a look on the dashboard says so. It's all worked out in your Ledger. If you use the CFO, it can see each credit's name and figures when it looks at your accounts.
- Jumping to a place on a page (from the dashboard, What's new or your CFO's "Show me") now stays on it in the iPhone, iPad and Mac apps while the rest of the page loads. Before, it could slide away.
- iPhone, iPad and Mac apps: "Checking may run low before payday" kept the amber dot, and the number on the app's icon, until payday. Once you've looked with "Show me", it now clears, and returns only if the low day changes. Bank problems stay until they're fixed.
- About in the menu: when it shows a dot, it now opens What's new, with the new items marked "New". Before, it opened the list of topics.
- Tap to pay with Apple Pay (iPhone app): when Wallet sent no amount or shop and you'd already typed the purchase in yourself, "Add the details" kept asking. It now shows what you typed that day or the next; choose it and the question goes away.
- Settings, Look: the box has the same shading as the boxes around it in a color theme, a team or a holiday scene. Before, it looked lighter and see-through on a phone, with an empty strip and a line above its first row.
- The tour: pressing Next no longer makes the highlight flicker. Before, it shrank for a moment when the next stop was on another page, and on the + button stop it jumped from the button to the menu.

## 0.2.11

- A team website or side-gig calendar that sends back just over the size Ledger reads is turned down with "That is too large to read." Before, it could stop Ledger until it restarted.
- "Set up AI" in the CFO's panel now opens the AI settings where you can see them. Before, the panel stayed in front of them, so the button seemed to do nothing.
- Another AI can run the basics, with a key of your own: Grok, ChatGPT, Gemini, Mistral, OpenRouter, or a model on your own computer (Ollama, LM Studio; not on a copy someone else hosts). Settings, "AI and logos", "Use a different AI". It writes the recap, suggests categories and answers the CFO's questions. Receipts, statements, pay stubs, logos and the full CFO still need an Anthropic key. Claude stays the default.
- Using another AI is safer after a security review: a saved key is only ever sent to the address it was saved with; addresses containing "?" or "#" are turned down; replies that are far too large are refused; a Ledger restored from a file without its connections won't use another AI until you add the key again.
- Apple Pay purchases, in the iPhone app: the first "Turn this on" opens a card saying the Shortcuts automation comes first, with the film and an "Open Shortcuts" button. Once it works, "Two things Wallet does" explains that Wallet sends a card's name, not its last four digits, and that if a card is slow to send the payment details, Ledger asks for the amount.
- A bill you added yourself now leaves the forecast once your bank shows it paid, even if it was paid early. Before, it stayed until its usual day, so the forecast could show you short when you weren't. Recurring shows the payment that counted under the bill (for example "Paid Dec 7 · City Water, $84.20"), with "That wasn't it" to put the bill back in the forecast, and "What this figure counts" says how many bills are already paid. A word shared with many shops (a town's name) or a round amount on its own isn't taken as a payment. Stores the charges marked "That wasn't it" (database change 3).
- In the iPhone and iPad apps, the strip behind the clock and camera takes the color of your look (a team, a color theme, a holiday scene) when the phone is set to dark. Before, it stayed black. Update the app to see it.
- Ledger's new logo: on the app icon, the wordmark in the app and on the sign-in and welcome screens, the README, the icon a browser shows for Ledger, and the small mark in emails.
- Budgets shows what's set aside beside checking. Under the tiles, "Checking · set aside · free to use" appears once a category that carries over has money left in it or a savings goal is linked to a checking account. Set aside is what's left this month in those categories plus what those goals hold; the line or its "?" lists them, largest first. If more is set aside than checking shows, the line turns amber and says "short by" how much (a transfer still on its way can do this). The forecast's "What this figure counts" says how much of it is set aside; it's still counted as yours to spend. Nothing is stored and nothing moves.
- Budgets can be read by paycheck. Once a payday is set up, "By month" and "By paycheck" switch the Budgets page: each coming paycheck lists the bills it covers and what's left after them, in amber as "Short by" when they come to more. A bill's ⋯ can move it to an earlier paycheck. Stores which bills were moved (a new table; database change 1).
- Side gigs: each claimed purchase can be for one gig and have a kind (supplies, equipment, meals and so on), and "Log miles" in the + menu keeps a gig's miles. The Taxes page makes a year's expense report for a gig, as a PDF with the receipt pictures or as a spreadsheet, and a gig's claims now come off that gig in the tax estimate. Stores the gig and kind on a purchase and a miles log (database change 2).
- The Budgets Income tile says "$X over income" in amber when the budget is more than income, instead of a minus before "unbudgeted".

## 0.2.10

- Edit can change a typed purchase's account ("Paid with", or "Into" for money in), so a purchase put on the wrong card can be moved to the right one. A purchase still waiting for the bank keeps waiting on its new account.
- Tap to pay: once a complete purchase has come through this phone's automation, Settings no longer says it "needs a fix". A run that arrives with nothing in it is kept as "A purchase at" its time, and Ledger asks for the rest. Two runs for one tap within two minutes are kept as one.
- In the iPhone and Mac apps, Settings opens with a line for each thing behind the amber dot (a purchase waiting for its amount or card, a bank to sign in to again, checking that may run low), with a link straight to it; a purchase waiting for its amount also shows on the dashboard. The dot clears as soon as it's dealt with, not at the next refresh. Needs the next app version.
- Setup no longer locks in a mistaken SimpleFIN token. "Used the wrong token? Paste a different one" removes the connection and brings the token box back. If the first reading of your banks fails, setup says so in plain words, with "Open SimpleFIN" and "Check again", and the failure no longer lingers after the connection is removed.
- Setup asks "About you" (your name and household) on its own screen before the questions about work.
- On an iPhone with its clock and camera in a strip down one side (the iPhone Duo's outer screen), Ledger's colors reach the edge and the Menu and + buttons sit in that strip. Text boxes on any iPhone stay at a size iOS doesn't zoom into, opened or closed. Needs the next app version.

## 0.2.9

- A bank disconnected and connected again at SimpleFIN no longer doubles its accounts: each carries on in the account Ledger already has. A Ledger already doubled combines them on its next update, keeping their history, goals and notes; Settings, "Synced accounts" says how many.
- Tap to pay: when two of your cards share Wallet's card name, the app asks "Which card is this?" once and remembers the answer on that phone. Settings, "Apple Pay and Siri" lists the cards it knows, each with Forget.
- The CFO seal in the side menu no longer shows a box when you point at it. It turns slightly instead, and stays turned while its panel is open.
- Statement reminders name what's wanted: the upload window lists each debt with the months still to upload this year (last December's too, in January and February). They start once one statement is in, and "Don't remind me" on the dashboard switches them off. Settings has its own "Statement reminders" row. They are no longer part of the summary email.
- Devices sharing one Ledger keep syncing across ordinary updates: they compare the shape of the data, which changes rarely, not the app version. When a device really has to update, it says so ("Update Ledger on this iPhone to keep sharing"), names the device that is ahead, and keeps what is added meanwhile.
- The "Upload debt statements" window: each debt still missing statements has "Type it in" (statement date, closing balance, and optionally the payment and interest), which needs no AI and counts exactly like an uploaded statement; typing a month again replaces it. Without AI the window is titled "Debt statements" and leads with typing them in. With AI, statements can also be dragged onto the window, and phones and tablets get "Take a photo".
- When a bank stops sending new figures, the notice and the alert email no longer say its connection "has probably dropped": SimpleFIN can show a connection as OK while sending nothing newer. They say how long it has been and to check that bank at SimpleFIN if nothing arrives by the next day.
- Settings, "Synced accounts": the "Reconnect at SimpleFIN" button was missing the space after "Reconnect".
- "Check again" on the dashboard's bank notice now says so when today's checks with SimpleFIN are used up, instead of doing nothing visible.
- When Ledger can't reach Anthropic or Gmail, the message no longer mentions a NAS: it says to check your internet connection.
- In the iPhone app: a tap to pay that arrives without its amount is kept, and Ledger asks for the amount (a notification, and "Add the amount" in Settings, Apple Pay and Siri). If Ledger already has the same amount on that card for that day, it asks whether this is a second purchase rather than dropping it.
- Two purchases of the same amount at the same shop on the same day are no longer taken for one reported twice. A report is only treated as a repeat when it comes within a couple of minutes of the first (within ten minutes for a shortcut that sends no time). The Menu button and the + step aside while the keyboard is up. Both need the next app version.
- Ledger asks SimpleFIN less often. SimpleFIN asks apps to stay at 24 requests a day or fewer and can switch off an app's access beyond that, and a household can have two Ledgers on one connection. Each Ledger now asks by itself at most 8 times a day, and at most 12 times counting "Sync now" and "Check again". When figures are late it asks every three hours, not every hour. Settings, "SimpleFIN Sync" shows how many requests have been made today, and any warning SimpleFIN sends about requests.

## 0.2.8

- Inside the iPhone and iPad app, Settings, "Apple Pay and Siri" lists what you can ask Siri. Settings search finds "Move this Ledger onto this iPhone".
- In the iPhone and iPad app, Settings, "Apple Pay purchases" is now "Apple Pay and Siri": the same switch also lets you add a purchase by asking Siri. Searching Settings for "siri" or "voice" finds it.
- That section no longer says "needs a fix" after a test run from Shortcuts, and its written steps describe the amount box as it looks now (an amount and a currency).
- In the apps, someone who chooses iCloud on the first screen is no longer asked about it again at the end of the setup guide.
- The privacy page says that a Ledger kept on an iPhone or iPad is part of that device's own backup, and how to leave it out.
- "Get sharper logos" is a new narrated film of making a free Logo.dev account and pasting its key into Ledger, beside the Sharper logos box in Settings.
- "Switch on AI" is now a narrated film of making an Anthropic account and key and pasting the key into Ledger, in place of the drawn guide. The written steps for the Anthropic key and for Sharper logos were corrected to match the sites as they are now.
- The Apple Pay wording says "tap to pay": only a tap at a card reader reports itself, not Apple Pay inside an app or on a website.

## 0.2.7

- A purchase added by voice from one of the apps is labeled "Added by voice" in its note.
- A Ledger on a server can be moved onto a phone or computer from inside one of the apps, and then says it has moved and stops updating from the bank.

## 0.2.6

- One search for everything: the magnifier beside the month (or "Search" above the phone's Menu, or the "/" key) finds a page, a setting, a purchase or a page of the guide. Everything is looked up on your own Ledger.
- Wording made shorter in the guided tour and at the top of Ask your CFO.
- Your whole Ledger as one file: Settings, "Download your data" now has "Download my whole Ledger". It holds everything you've entered and is locked with a password unless you choose otherwise. Sign-ins are never included, and the bank connection and saved keys only if you ask, and only in a locked file. A new section, "Bring in a Ledger", replaces what is here with such a file once you type the words to confirm. Sign-ins on the copy stay as they are, what was there is set aside first and "Undo the last bring-in" puts it back, a file from a newer Ledger is refused, and a file from a different Ledger never brings its bank connection.
- Settings is calmer throughout: each section opens with one sentence, the detail sits behind a "?", and the busier ones (AI and logos, Summary email) are laid out as boxes with their state at a glance.
- For the iPhone, iPad and Mac apps: a Ledger now says how far it goes for the apps (`app` in `/version.json`), so an app can say plainly when the Ledger it opens needs updating.
- A bank removed at SimpleFIN no longer leaves its accounts looking connected. After a couple of days of healthy updates without them, an account that held nothing is removed and any other is kept by hand at its last balance with all its history; Settings, "Synced accounts" lists which. If the bank is connected again under new ids, the account carries on in place, with no twin and no doubled transactions.
- Settings, AI: "Which model does what". With your own Anthropic key, each AI skill now runs on the model that gets the most out of your credit: Haiku for everyday jobs (the recap, receipts, category and budget suggestions, logos), Sonnet for documents and Ask your CFO. Each skill shows what it has cost this month and about what one request costs on either model, and can be moved to the other model. Opus is no longer used; a copy that was set to Haiku for everything stays that way.

## 0.2.5

- If you forget the password on a self-hosted copy: `docker exec -it ledger node server/reset-password.js --yes` on the machine that runs it clears the password and signs every device out, touching nothing else. Then set a new one in Settings.
- Settings, AI: a line beside the model menu on which model suits what.

- The apps' Settings rows and guide wording know about sharing one Ledger through a shared folder (an app feature; nothing changes for a Ledger on a server).

- The first time a device adds a purchase, the form starts on the account the household used last, on any device, where it used to start on Cash.
- In the iPhone, iPad and Mac apps the backup screen is now "Backups", and a change that could not be kept when two devices saved at once says what to do.
- Faster pages: the checking forecast, recurring bills and the tax estimate are worked out once after each change, not again for every card that needs them.
- A Ledger kept inside one of the apps notes when a person changed it and when a bank update did, so the app can save it to the household's own iCloud for their other devices. Nothing changes on any other kind of copy.
- Inside the iPhone, iPad and Mac apps, searching Settings for "iCloud" finds iCloud Backup. A device that only shows another device's Ledger takes a newer copy in without the app being closed.
- On a phone, the Menu and + buttons and the choices inside them act when the finger lifts, so they respond on the first press even when the phone withholds the click.
- On a phone, the Menu and + buttons no longer vanish on a page whose first box takes the focus by itself (Settings, where no password is set). They step aside only while the keyboard is really up.
- Inside the iPhone, iPad and Mac app, this device's own notices are easier to find: Settings, "Notifications" starts with "Notifications on this iPhone" (or iPad, or Mac) with its own switch, and the dashboard offers them once. The email rows beneath are now named for what they are ("Email alerts").
- Settings, "Synced accounts" shows how each bank's connection is doing. Accounts sit under their bank, with a green light and "Up to date", or an amber edge saying what is wrong (needs you to sign in again, the last update didn't go through, no new figures in days) with "Reconnect at SimpleFIN". Each account shows when it was last updated. On the Accounts page an affected account carries a small amber light that leads there.
- Alert emails (a bill due tomorrow, checking running low, a category over budget, a dropped bank) are laid out like the summary email, in the same dark card with the Ledger mark, in place of plain text. The plain words are still sent alongside for mail programs that want them.

## 0.2.4

- A bank connection that has dropped is said louder. The notice now shows as one slim line at the top of every page, not only on the Dashboard, so figures that have quietly stopped are never mistaken for current ones.
- With Alerts switched on, Ledger emails when a bank needs signing in to again, when bank updates have been failing for half a day, or when a bank has sent no new figures for days. Each break is told once.
- A bank with a checking account or a card is flagged after three quiet days (it was five); others still after five.
- "Hide for a week" on that notice is forgotten once the bank is well again, so the next break always shows.

## 0.2.3

- For the apps: a Ledger kept inside one of them can be started as a copy that only shows (`LEDGER_VIEW_ONLY`), for a device that follows another. Such a copy refuses every change, holds no bank connection or keys, and reaches nowhere. Nothing changes for any other copy.
- Diwali's scene has its dates through 2036 (they stopped at 2030).
- Show me how: a guide opened from the list at the top of About has "Take me there", which opens the page the guide is about and rings the control it starts from. The line saying a guide's figures are made up is gone.
- For the iPhone, iPad and Mac app: a device's key can also ask for a short list of notices (a bill due tomorrow, a failed bank sync, checking forecast low, a category over budget) so the app can show them as notifications it makes itself. Names and dates only, no amounts; nothing is pushed through any outside service, and it does nothing until switched on in Settings, App Preferences.
- Apple Pay purchases: in the iPhone app the setup steps have a narrated film, "Watch it done, with sound", of building the Shortcuts automation with Ledger's own Record a Purchase action. It also sits under Show me how in About, inside the iPhone app.
- Apple Pay purchases: the setup steps name the Shortcuts trigger as it is now called, Wallet ("When I tap a Wallet Card or Pass").
- "Connect your bank" under Show me how is now a narrated film of SimpleFIN's own site and then Ledger, in place of the drawn guide.
- About: the drawn guides sit behind a "Show me how" row that unfolds, like the topics beneath it.
- Fixed on a phone: Settings, Synced accounts shows each account's name and balance again, with its type menu on a line of its own (the menu had been squeezing the name away and pushing the balance off the edge).
- On a phone, a scene's sun or moon is left out, since it had nowhere to sit but over words.
- Fixed: holiday and season scenes with a sun or moon draw and move again (a slip earlier in this version left them blank).
- About in a themed look: topic rows are plain rows again, and on a phone the guides are listed one to a line.
- On the plain light look the chosen side of a two-way choice is a white pill with a soft shadow.
- Fixed on iPhone and iPad: a date box no longer runs past the edge of its form or pop-up, and its date sits at the left like every other box.
- The chosen side of a two- or three-way choice (Money out / Money in, List / Calendar, Just this time / From now on, the payoff order) is a clear filled pill in every look; over a scene, team or photo it was hard to tell which side was chosen.
- On a phone, the space between a form's boxes is even whether or not a box has a hint under it, and "Nothing due" on Taxes stays on one line.
- Fixed on iPhone and iPad: a Settings row with a logo in its title (SimpleFIN Sync) is the same height as its neighbors, with its note on the same line as theirs.
- Fixed on a phone: a row's "⋯" menu with many choices scrolls instead of squeezing them, so a choice's second line no longer runs into the next.
- Fixed in a themed look: an opened Settings section such as SimpleFIN Sync or Passkeys no longer shows its words pressed against a rounded box.
- "Show me how": thirteen short drawn guides with made-up figures (reading a receipt, connecting a bank, paydays, splitting a purchase, planning next month, changing a bill, and more). They open from About, from the tour and beside the thing they explain.
- Change a bill's amount or day from the Recurring list ("⋯", "Change amount or date") or from a day on the bills calendar: just this time, or from now on. A moved bill is drawn on its new day and marked "Moved from".
- Bills calendar wording: "Payday", "Choose a day to see it, or to add a bill on it." and "Take off my usual everyday spending".
- Cards are more solid over the Christmas and winter scenes in the dark look; on a phone a scene's moon steps away once the page is scrolled; a debt with no logo shows an icon for its kind.
- Fixed on a phone: Settings rows with a switch no longer run their words into the row below; the "Pay off" choice on Debt fits its card; the waiting dot beside a long purchase name is no longer cut off.
- The scene menu is in three groups: Automatic, Seasons, and Holidays in the order of the year.
- The welcome after signing in says "Powered by Claude" only on a copy whose AI runs on an Anthropic key; otherwise it shows the logo alone.
- The Hanukkah greeting shows a menorah, the Thanksgiving greeting a turkey, and the Lunar New Year greeting the character 福 (good fortune) on a red diamond.
- Fixed: a holiday greeting could run off the side menu the first time its scene was chosen, until the app was reopened.

## 0.2.2

- Fixed: the checking estimate and the Ledger forecast left out money the bank had received and not yet posted (a paycheck showing in the available balance), so they could sit a whole paycheck under the bank's own figure. It is counted now, and listed in "How it's worked out".
- Transactions: a month with nothing in it yet says so by name ("No transactions recorded for December, yet"), with a button to see the month before.
- Six more holiday scenes, each with a greeting: Hanukkah, Diwali, Kwanzaa, Lunar New Year, Eid al-Fitr and Día de los Muertos. None shows unless you check it in Settings, Look, "Holiday and Season Themes", "Show these holidays". Diwali's dates are in through 2030.
- With "the seasons, and the holidays you check", a holiday you have not checked now gives way to the season's scene.
- Ask your CFO takes you there: when an answer says to open a page or press something, "Show me" buttons under it open the place and ring the control. It can also draft a recurring bill for you to confirm.
- Team Themes: each of the three sections under "Make your team your own" says what it is for, with its current setting at the right.

## 0.2.1

- In a holiday scene, a team theme or a photo backdrop, the words on a Settings row no longer run under its on/off switch.
- "Back to the standard look" sits under the Look card, beside "Saved on this device only".
- The Ledger forecast on payday: its line starts at today's balance and runs on through the weeks ahead, so it is no longer flat; the card has more room on a phone.
- A team's or school's website that shows a placeholder at its short address is read at its "www" address.

## 0.2.0

A redesign of every page. Nothing you've entered changes.

- Dashboard: it opens on the Ledger forecast, one card with what's left before payday, a balance line and a status sentence. Blocks can be shown, hidden and dragged into your own order on every device ("Customize this page"). Every device starts on the new layout.
- Drag by six dots wherever a list has an order: dashboard blocks, budget categories, accounts, savings goals, and debts.
- Debt: "Pay off" chooses the order the plan follows (smallest balance, highest rate, or your own).
- Row actions behind "⋯" everywhere; Ledger's own confirm pop-ups; Undo when removing a goal, holding, hand-kept account or category.
- Amber for over budget; red only for below zero and Remove.
- Settings in groups, with switches on rows; Taxes reordered; a shorter setup guide and tour; empty pages that say what belongs there.
- A bill with no saved pay link shows the company's website when Ledger already knows it for the bill's logo. Worked out in the page; nothing is sent.
- Holiday scenes: choose which holidays show (Settings, Look). A new copy starts with none checked; existing copies keep all eight. A greeting replaces the characters in the app, fireworks are softer, and one box says whether the scene is moving.
- Team Themes: a team's own settings in a panel; uploaded logos are cut out more cleanly; logo previews are fetched by the Ledger server, so the picture site never sees the person's device (the page's content rule no longer allows those sites).
- Your Own Photo: the framing tool is named, and its preview shows the dim and blur.
- With AI on, names of people, employers, accounts and banks are always swapped for labels before anything is sent. The switch for it is gone.
- License: from this version Ledger is under the Apache License 2.0 (it was MIT). The code is as open as before; the name Ledger, its logo and the CFO owl are not part of the license (see `TRADEMARKS.md`).
- Eight small font files are bundled for the holiday greetings (SIL Open Font License and Apache 2.0; licenses beside them in `public/fonts`).

## 0.1.43

- An Apple Pay report can carry the moment the purchase happened, so one sent later is dated correctly.
- Drag a picture of a receipt onto Ledger, anywhere in the app, and it goes straight to the reader.
- Groundwork for the phone app: its own lock can be switched on and off from Settings, "App Preferences"
  (shown only inside the app). The same section serves a Mac app: its lock, and a figure in the menu bar.
- Groundwork for a Mac app that keeps Ledger on the Mac itself: when it is started that way, Ledger answers only to its own app.
- The setup guide is shorter and clearer: a brief bank step with a link to check whether your bank is covered, plainer side income and tax steps (the tax section can be switched off there), and a new optional step, "Your CFO", for adding an Anthropic key.
- The dashboard's text sizes, corners and spacing are tidied onto one scale. A small change to look at; the first step of a dashboard you will be able to arrange yourself.
- The logo's line now breaks where the g's tail passes through it, and the home-screen icon is the two bars and the L, which reads at small sizes where the full word could not. (An icon already on a home screen stays as it was until the app is removed and added again.)

## 0.1.42

- For a side gig paid by booked classes: "Class verification" on the class goal card. Paste your payment
  details page and Ledger records what each class really paid and how it ended; the forecast learns from
  the classes you have confirmed. A class pasted twice is counted once.
- Groundwork for a phone app's home-screen widget: a phone can be given a key of its own that opens three
  figures and nothing else (what is left before payday, what is in checking, the day they are for). No
  key exists unless you make one, and Settings lists and removes them.
- The CFO owl has been redrawn by hand: feathers, amber eyes and half-moon reading glasses. While a
  receipt is read he holds your picture in his wings and reads it line by line, then looks up.
- The guide and Ask your CFO now say what happens when you take cash out of a connected account.
- A bill can remember the account it is usually paid from (checking unless chosen), used when a bill is
  marked as paid from the phone app.
- Fixed: in Apple's browsers (Safari, and every browser on an iPhone or iPad), with Ledger reached at a
  plain http address on the home network, the page reloaded itself a moment after every change of page.
  Pages jumped, the guided tour ended by itself, and a receipt photographed from the dashboard could be
  lost before it was read. Ledger now changes page in a way that browser does not reload for.
- Fixed: on a phone, the red Remove choice in a row's menu showed as a blank red bar.
- Fixed: in the "New in Ledger" line a comma could start a line by itself.
- Tidier pages: several long explanations on the Dashboard, Transactions, Budgets, the bills calendar
  and Investments now sit behind a small "?" that unfolds them when you want them.

## 0.1.41

- Team Theme can use two logos. Where a team has a second mark (a school's monogram and its
  mascot, say), the first stays in the small spots, the side menu and the phone's + button, and the
  second is shown large and faint behind the page and in the phone's menu. A menu there flips the two
  or uses the first one everywhere, and a second logo can be added by hand for a team you uploaded.
- The Team Theme section is much shorter. With no team it shows only the Find box, with "use its
  website" and "upload a logo" as links. With a team it shows the team, "Change team" and three folds
  (Logos, Colors, Name) that hold the adjustments. Nothing was removed.
- Appearance is regrouped into folds, in this order: Preset Color Theme, Custom Color Theme, Holiday and
  Season Themes, Team Themes, Your Own Photo, then Text, Size and Accent. Light or dark now sits inside
  each theme it applies to, and the switches for holiday characters, fireworks, leaves and snow are with
  the holiday themes. The theme in use starts open; your choices are unchanged.
- A side gig paid by booked classes: the dashboard's class goal card now says whether the month is on
  target. Days that aren't open for booking yet are filled in at your usual pace, each week's count is
  listed, and next month's bookings get their own line as soon as they exist.
- Fixed: for a side gig paid by booked classes, the month's incentive was expected a week early in the
  forecast whenever a month ended on a Sunday.
- A side gig paid by booked classes: paste a copy of your schedule page into the class goal card and
  Ledger picks out trial classes and ones booked at short notice (which pay a little more). A trial whose
  student didn't come can be checked as a no-show. It is read on your own Ledger, sent nowhere, and no
  student's name is kept.

## 0.1.40

- Fixed, in the Home Assistant phone app: after moving from one page to another, the page you left could
  stay showing through the new one, with a second "Ledger" header across the top. Ledger's page fade is
  now left out when it runs inside Home Assistant, so a page change is a plain switch there.
- The strip behind the phone's clock follows the look you chose, and a change of team.
- In a Team Theme the stray streak of light beside the phone's logo button is gone.

## 0.1.39

- Your team as the look. Settings, Appearance, "Team Theme": type a college or professional team
  and choose it from the logos shown, or upload a logo. Ledger uses the team's own colors, lays the
  logo large and soft behind the page, and on a computer stands it at the foot of the side menu. Teams
  are found in a list the server downloads about once a week from ESPN's public team lists (about 940
  teams: NFL, NBA, MLB, NHL, WNBA, MLS and college), with TheSportsDB as the fallback. The logo is
  kept on that device only, and the app ships with no team's logo or colors. On a phone the + button
  wears the logo and the opening screen shows it; charts take a second color from the team, and the
  confetti for a paid-off debt or a month under budget is in the team's colors. On a computer the
  team's name is written across the top of the dashboard, in one of five letterings you choose. It
  works on a light page or a dark one, remembers your last four teams for one-tap switching, and can
  show the large logo as a pale outline. An uploaded logo has a plain or shaded box removed from behind
  it and takes the box's color as the team's; you type its name, or have your AI read it. For a
  school or club the list doesn't have, give its website: Ledger reads the name, the site's own logo
  and its colors from that page. Two color pickers let you correct the colors by hand.
- In a Team Theme the phone's menu dial carries the team's logo, large and faint, behind the CFO seal.
- A new still colorway, Copper: a night-blue page with a copper accent (light version too).
- The guided tour has a new stop, "Make it yours", on changing how Ledger looks.
- Where each dollar goes. Reports has a new table showing each kind of spending as a share of the
  month's income (or of everything spent), with fixed bills and everything else subtotalled, what was
  left over, and the last six months side by side so a share that jumps stands out. A phone shows the
  last three months.

## 0.1.38

- Your balance on every day ahead. On the Recurring page's calendar, each coming day shows your
  projected checking balance at the end of that day, worked out from the bills, card payments and
  paychecks Ledger knows about, with the lowest day pointed out. A checkbox takes your usual everyday
  spending off as well.
- Test a purchase. Under the calendar, type an amount and a day to see what it would do to the days
  ahead and whether checking would run low. Nothing is saved.
- Amounts that change on a day. When you know the rent goes up in March or a raise starts in January,
  "Its amount is changing" on a bill (Recurring) or a payday (Settings, Paydays) takes the new amount
  and the day it starts. Nothing changes before that day; from it on, the forecast and the bills
  calendar use the new figure.
- Adding a vehicle is one step. Choosing "Lower it a little each month" in "Add an account by hand" now
  asks its model year, kind, how well the model holds its value and (optionally) the odometer right
  there, and "Add it" sets everything up. Before, a second panel opened afterward and asked how its
  value is kept all over again. A year in the name, such as "2019 Sedan", fills in the model year.

## 0.1.37

- Sharper logos, if you want them. Without a key, a shop's logo is the small icon from its website.
  Settings, "AI recap and logos", "Sharper logos" now takes a free Logo.dev key of your own, and with
  one Ledger shows proper company logos instead. It walks you through getting the key and checks it
  before keeping it. What it sends is each shop's website name and your key, to Logo.dev; nothing about
  your purchases. Nothing changes unless you add a key.

## 0.1.36

- Home Assistant now calls add-ons apps, and Ledger's pages and notes say so too. Nothing about
  installing or updating has changed.
- A budget month that starts on a day you choose. If your money works around payday on the 20th, say,
  set that at the foot of the Budgets page ("When your budget month starts") or in Settings, "Budget
  month". Budgets, what is spent and left, the pace line, carry-over, planning the next month, reports
  by month, the recap, the summary email and budget alerts follow it; taxes, bill dates, the checking
  forecast and net worth stay on real dates. It is the 1st unless you change it.
- Your home, vehicles and other property in your net worth. On the Accounts page, "Add an account
  by hand" has "A home, vehicle or other property": type what it is worth and update it when you like.
  As you add it, and later under "How its value is kept", you choose between two ways. Type it in: a button opens Zillow in your
  own browser, and nothing is sent anywhere. Or, for a home in the United States, look it up each
  month: Ledger asks RentCast for an estimate once a month, using a free key you make there yourself.
  That sends the home's address to RentCast and keeps it in your Ledger; it is off unless you set it
  up, and typing a value yourself switches it off again.
- A vehicle's value can lower itself each month. Type what the car is worth today and Ledger lowers
  it a little each month so it isn't frozen until you next update it. It is an estimate, not a Kelley
  Blue Book value; a button opens Kelley Blue Book for checking it, and typing a new figure restarts
  the lowering from there. Nothing is sent anywhere.
- The setup guide can add a vehicle whose value lowers itself: check "It's a vehicle" beside its
  name and value.
- The rate a vehicle's value is lowered at is now worked out from its model year, its kind (car, SUV,
  pickup, hybrid or electric) and, once there are odometer readings, its real mileage, using averages
  from the Bureau of Labor Statistics and iSeeCars. A particular model can differ a lot from its kind,
  so a rate of your own still works. It remains an estimate, not a Kelley Blue Book value.
  You also say how well the model holds its value (well, about average, poorly), which matters more
  than its kind.
  The figures were fitted to used-vehicle values looked up by hand for about thirty popular models:
  about 8% a year at one and two years old, 10% from three to six and 13.5% after, a quarter less
  for a model that holds its value well and half more for one that does not.
  "Where does this figure come from?" shows the sum for your vehicle, the studies behind it and how
  to compare it with Kelley Blue Book.
- A vehicle's model year and kind can be filled in from its VIN, if you choose. That sends the VIN,
  and nothing else, to the U.S. vehicle safety agency's free decoder; Ledger does not keep it.
- Mileage from the pump. After a fuel receipt is read, your CFO asks what the odometer says (it can
  be skipped), and a vehicle's "How its value is kept" panel has a box for it too. Once two readings
  are a couple of months apart, Ledger works out the miles a year and uses that for how fast the
  vehicle's value is lowered, unless you set a rate of your own. Readings stay in your copy.
- Where the money went, on the Reports page: one month as a single picture. Money in on the left,
  each kind of spending and what was left over on the right, each band as thick as its amount.
- A calendar view of bills on the Recurring page, with each bill on its day and paydays marked.
  Choose a day to see what is due, or to add a bill on that day right there.
- Feature of the week. On a computer, a small card under "Ask your CFO" in the side menu names one
  thing you could use and haven't set up yet: only what applies to your household, a new one each
  Monday. "Tell me more" opens a short description with "Show me" and "Ignore". Once opened it is put
  away until the next Monday, and "Ignore" stops that suggestion for good. It isn't shown on a phone.
  Settings, "Feature of the week" switches it off, and "Show me another feature of the week" there
  points you at one straight away, on any device.
- "Add an account by hand" is at the top of the account list on the Accounts page, not the foot.
- The logo's fade at the end of its loop is one solid shape, in the app and on the project's page.
- The setup guide's accounts step can add a home or vehicle, and the guided tour mentions the new
  calendar, pay links, payoff comparison, property and the money-flow picture.

## 0.1.35

- Try a different plan, on the Debt page. Smallest balance first (the order the page follows) and
  highest rate first are shown side by side, each with the month you'd be clear and the interest from
  here. Two boxes try another monthly extra or a one-time amount. It changes nothing and doesn't say
  which order is better.
- Months of expenses covered, on the Accounts page: your savings divided by your usual monthly
  spending (the average of the last three finished months). An account set aside for taxes is left out.
- Hide names from the AI (Settings, "AI recap and logos"). Off until switched on. The recap and Ask
  your CFO are then sent plain labels in place of the household's names, employers, side gigs, accounts
  and banks, and the real names are put back in the answer. Amounts, dates, shops and bills still go.
- Demo mode, for showing Ledger publicly with made-up figures: a copy started with `LEDGER_DEMO=1`
  needs no sign-in, refuses anything that brings in real data, sets a password, sends email or calls
  an AI, and wipes whatever visitors change within the hour. Ask your CFO there shows example
  questions with answers written ahead of time, and says so. Does nothing unless that is set.
- A live demo with made-up figures is linked from the project's page on GitHub.
- Reading a receipt shows your CFO's owl reading it, then a sentence saying where you shopped, what
  for, how much and on which account, above the details you can correct. Nothing is added until you
  press Add, as before.
- A pay link on a bill (Recurring page): save the address of the company's own payment page and
  "Pay it" opens it in a new tab. Ledger never pays anything; it only saves you finding the page.

## 0.1.34

- Security: the library Ledger sends email with (nodemailer) is updated from 7.0.13 to 10.6.1, which
  closes a list of published advisories. Ledger only sends email to addresses the household typed in
  Settings or on the Taxes page, so the risk was small, but there is no reason to stay on the old one.
- Every address an email is sent to is now checked once more just before sending, and anything that is
  not one plain address is refused.

## 0.1.33

- Categories in your own order. On the Budgets page the arrows beside a category (or "⋯" on a phone)
  move it up or down within its list, and every category menu in the app follows the same order.
  Nothing filed in a category changes.
- Organize, beside each category: move it between flexible spending and fixed bills, put it in a group
  of your own (Giving, Food, Kids…), merge it into another category so its history goes with it, or
  hide one you no longer use without losing its past.
- Plan next month before it starts. "Plan next month's budget" at the top of the Budgets page opens the
  coming month; amounts typed there begin on the 1st and this month is left alone. Works with both ways
  of budgeting.
- A category can be left out of the budget (Organize, "Leave it out of the budget"): for work expenses
  you are paid back for, and the like. What is filed there counts in no budget, total or report, and
  the Budgets page shows what went out and what came back.
- Accounts and savings goals can be moved up and down. Goals that share an account are filled from the
  top, so their order decides which is filled first.
- On a phone, the dashboard's cards can be put in your own order ("Choose what shows here").
- Updating is easier to find: Settings, "Updates" shows the steps at any time (Docker installs), the
  About guide explains updating for each kind of install, and the project page has its own heading for it.
- Ask your CFO how to do something in Ledger ("can I plan next month's budget?") and it names the page
  and the button. It is given a short map of the app with each question, on both AI routes.
- The About guide can be searched. Type what you are after and it lists the pages that cover it, with
  the sentence it was found in. It works without any AI.
- Settings has a search box at the top. Type your own word for something ("bank", "dark", "backup")
  and it lists where that is changed; choosing one opens it. The sections a device opens most often
  are kept one tap away under the box. That count stays on the device.

## 0.1.32

- Paydays for people who are retired or on benefits. When you add a payday you now say what it is: a
  paycheck from a job, Social Security or other benefits, a pension, or other regular income. Only a
  job is ever asked for a pay stub. For the others Ledger says plainly that the money counts as income
  but is not in the tax estimate unless you enter it yourself, with a link to where that is done.
- Paydays now points to Side gig for pay with no tax taken out.

## 0.1.31

- Fixed for plain Docker: a new copy could never set its password. Settings said to open Ledger "on the
  Mac that runs it", and with no password most of Settings stayed hidden, including the bank connection,
  the AI key and Updates. A browser on the computer that runs Docker, or on the same home network, can
  now set the first password. Nothing changes inside Home Assistant or on a copy that already has one.

## 0.1.30

- Currency: Settings, "Currency" (and the setup guide's first step) lets a household choose the money it
  uses, from 22 currencies. Every amount is then written with that symbol, in the app, in the summary
  email and alerts, and in what the AI features are told. It changes how amounts are written only:
  nothing is converted, and a household has one currency. US dollars stay the default.
- Fixed for plain Docker on Windows: the two lines that update Ledger no longer use `&&`, which the
  terminal in Docker Desktop on Windows refuses. Updating is now `docker rm -f ledger`, then the start
  line with `--pull always`. If your copy's own "How to update" box still shows a line with `&&`, use
  the two lines in the README instead.

## 0.1.29

- Links that say where a setting is now take you to the setting itself: the right section opens, the
  exact box or switch is brought into view, and it is ringed for a moment so you can see which one is
  meant. "Turn on AI", "Connect your bank", the "needs AI" messages and every "Show me" under What's
  new all work this way.

## 0.1.28

- About, "Ask for something or report a problem": on a copy you run yourself, this now opens this
  project's issues page on GitHub, where reports are read. Before, what you typed was saved on your own
  copy and reached nobody. Nothing is sent from Ledger; the button only opens the page.

## 0.1.27

- Ledger run with plain Docker now says on the dashboard when a newer version is out, with what changed
  and the two lines that update it. It looks at this project's page on GitHub once a day, sends nothing
  about your household, and can be switched off in Settings, "Updates". Nothing changes inside Home
  Assistant, which already offers updates itself.

## 0.1.26

- An account can be left out of the budget (Accounts page, "Leave out of the budget"): its balance still
  shows, and its spending stops counting toward budgets and totals. Made for personal "fun money"
  accounts and children's accounts.

## 0.1.25

- Ledger started with plain Docker and no time zone now takes its time zone from the first browser that
  opens it, so "today" is your today and not world time. Home Assistant already gives Ledger the house's
  time zone, so nothing changes there.

## 0.1.24

- Ledger now arrives ready-made. Home Assistant downloads a finished image in place of building it on
  your own machine, so installing and updating take about a minute, not ten or more on a small computer.
- For plain Docker there is a ready-made image too, started with one line (see the README).

## 0.1.23

- A page left open from before an update no longer goes blank: it reloads itself once when its files have been replaced.

## 0.1.22

- The bank section in Settings is now "SimpleFIN Sync", with SimpleFIN's logo beside it.

## 0.1.21

- On a phone, the "filed under Other" card on Transactions no longer squeezes its words into a narrow strip.
- A copy hosted behind a web sign-in with no Ledger password can reach the bank token box and the rest of Settings (this never affected the add-on).

## 0.1.20

- Settings, "Bank connection" is now "Bank connection (SimpleFIN)", with numbered steps and a full-width box plainly marked "SimpleFIN setup token".

## 0.1.19

- Sensors: the page and these notes now say plainly that a sensor you switch on can be read by every Home Assistant login, not only administrators.
- A sensor with nothing to report says what it needs (a checking account, a payday, a budget).
- The number sensors carry units and classes, so Home Assistant can graph them and keep statistics. "Left before payday" is in USD.
- Switching off a sensor that was never on no longer creates it in Home Assistant.

## 0.1.18

- Optional sensors for your automations: a bill due tomorrow, checking forecast to run low, a budget over, days until payday, what is left before payday, and budget used. Each is off until you switch it on in Settings, "Home Assistant sensors".

## 0.1.17

- Settings, "Download your data" and these notes now explain how Ledger is backed up: it is part of Home Assistant's own backups, which can keep an encrypted copy off your machine.

## 0.1.16

- The first Ledger password can only be set from inside Home Assistant. A port you open yourself can never be used to claim the copy.

## 0.1.15

- Setup guide, first step: on a computer the Save button lines up with its boxes, and the closing sentence reads correctly.

## 0.1.14

- Answering "which job was this deposit for?" only accepts money in, and says so plainly when it is sent something else.

## 0.1.13

- A job is now matched to money you typed in yourself, such as cash in hand: a deposit that carries the gig's words counts even when it was filed as plain Income, and is moved under the gig once matched.
- Reading a calendar with no word filter no longer keeps its events' titles, only their times.
- Home Assistant is asked for your calendars only while a gig is set to "By booked sessions".
- Clearer message when a chosen Home Assistant calendar can't be read, and a note when the forecast has nothing to estimate from.
- The notes say how to switch on Watchdog.

## 0.1.12

- Every side gig can now say how it pays (Settings, "Side gig"): the average of its deposits as before; about the same each week or month; booked sessions read from a calendar at your own rate; or jobs you type in with what you expect and when.
- A booking calendar can be one of your Home Assistant calendars, with nothing to paste, or a private iCal address. For the first, the add-on reads that calendar's events from Home Assistant: a third call, read-only like the other two.
- The forecast uses a labeled estimate past your last booked session and in weeks with no job typed in.
- Jobs past their pay day move to "Owed to you" and stay until you say what happened; the dashboard mentions them.
- A deposit close to a job's amount checks it off only when it is the one job it could be; otherwise Ledger asks.
- With no budgets set, an AI-written recap no longer reports spending against "a $0 budget".
- Fetching shops' logos from the internet can be switched off in Settings, "AI recap and logos", and the setup guide's last step says so and offers the switch.
- If Ledger stops answering, Home Assistant now starts it again.
- Everyone who installs this version builds from the same pinned base.
- The notes are corrected on who can open Ledger: Home Assistant administrators, and nobody else.

## 0.1.11

- With no debts recorded, the recap no longer mentions a debt-free date or a mortgage.
- The basic CFO sees the Cash account in the same list as your other accounts.

## 0.1.10

- The basic CFO now sees your Cash account as well, so what it says agrees with the Accounts page.
- An answer from Home Assistant that Ledger can't read is reported in Ledger's own words.

## 0.1.9

- Tightened how Ledger uses its permission to call Home Assistant: its token only ever goes to Home Assistant itself, only two calls can be made with it (listing the AI Tasks, and asking one), and the chosen AI is checked to be an AI Task before every call.
- Settings shows the AI as "On" when Home Assistant's AI is in use.

## 0.1.8

- A second way to the AI features: Ledger can use the AI already set up in your Home Assistant (its AI Task), with no second key. Choose it in Settings, "AI recap and logos". It gives the basics: the dashboard recap, category suggestions and a CFO that answers from your month's figures. An Anthropic key of your own still gives everything, and works best.
- For this the add-on now asks for permission to call Home Assistant. It uses it for the AI Task only, and only if you switch that on.
- With a model that isn't Claude, the CFO is your "Chief Financial Officer".

## 0.1.7

- The state menu has "Not in the United States", in the setup guide and on the Taxes page. Choosing it switches the tax section off; choosing a state later switches it back on.
- The setup guide follows that choice: it leaves out the questions about filing taxes and passes over its Taxes step.
- The setup guide's welcome now says the copy lives on your own machine.
- "Suggest budgets for me" works on a new copy again, with or without an AI key: from your spending once a month of it is in, otherwise from your paydays.

## 0.1.6

- No state is assumed any more. The Taxes page asks you to choose yours first, from a map of the United States or a list, and shows nothing else until you do.
- Not in the United States? The tax section can be switched off, on that first screen or in Settings, "Tax section". It leaves the menu, and Ledger stops holding money back for tax and asking for pay stubs.

## 0.1.5

- Ledger now stops cleanly when Home Assistant asks it to (a backup, an update, a restart). Before, it was shut off after a ten-second wait and showed as "error" for a moment during backups.
- This changelog.

## 0.1.4

- A new copy starts on the plain look. The holiday and season scenes are still in Settings, Appearance.

## 0.1.3

- A new copy starts with no budgets set, and the dashboard's summary says so, in place of starter amounts nobody chose.
- Added a clock check, so you can see which time zone Ledger is working by.

## 0.1.2

- "Today" in the checking estimate always follows your Home Assistant's time zone.
- The Apple Pay section is hidden here, since it cannot work inside Home Assistant.
- The guided tour leaves out the stop about adding Ledger to a phone's home screen.
- Home Assistant pauses Ledger for the few seconds a backup takes, so the database is always copied whole.

## 0.1.1

- Settings now shows every section straight away. Home Assistant signs you in, so no Ledger password is needed; before, most of Settings stayed hidden until one was set.

## 0.1.0

- First version as a Home Assistant add-on: opens from the sidebar, keeps its data in the add-on's own folder, and opens no network port unless you choose one.
