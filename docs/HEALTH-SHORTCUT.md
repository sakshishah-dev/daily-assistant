# Steps from an iPhone Shortcut

Apple Health has no web API and a Home Screen app cannot read it, so a Shortcut on the iPhone sends your recent daily step totals to the app. The history before you set this up comes from the export file instead (Settings > Health: steps > Import my history).

## What to know first
- iOS cannot read Health data while the phone is LOCKED. A "Time of Day" automation at night may run and read nothing. So run the Shortcut when the phone is unlocked (when an alarm is stopped, when you open the app, or when the charger is connected).
- Every run sends the LAST 7 DAYS. The server saves them by date (the newest value for a date wins), so a missed day fills in on a later run. Running it twice is harmless.
- iPhone and Apple Watch can record the same walking. "Find Health Samples" can return both. This has NOT been checked against Sakshi's phone yet: compare one day with the Health app after step 9, and if the Shortcut is higher, add the source filter in step 3.

## Make the key (in the app)
1. Settings > Health: steps > Create a key. Copy it now. It is shown once.
2. On the same screen, copy the Shortcut address (https://daily-assistant-eta.vercel.app/api/health/steps).

## Build the Shortcut (Shortcuts app)
1. New Shortcut, name it "Send steps".
2. Add "Repeat" with 7 repetitions. Inside it we work out each day's total.
3. Inside the Repeat: "Adjust Date": subtract (Repeat Index minus 1) days from Current Date, start of day. Then "Find Health Samples" where Type is Steps, Start Date is in the day, filter Source is your Apple Watch (or your iPhone if you have no Watch). Skipping the Source filter may count walking twice.
4. "Calculate Statistics": Sum of the Health Samples (the Value).
5. "Format Date" of that day with custom format yyyy-MM-dd.
6. "Dictionary": date = the formatted date, steps = the Sum (round to a whole number). Add it to a List with "Add to Variable" (variable name days).
7. After the Repeat: "Dictionary" with key days = the list.
8. "Get Contents of URL": the Shortcut address, Method POST, Headers: Authorization = Bearer (word, one space, then your key), Content-Type = application/json. Request Body: JSON, use the dictionary from step 7.
9. Run it. You should see {"ok":true,"saved":7}. In the app, Steps now shows the days and "Last synced" updates. Compare yesterday with the Health app. They should match within a few percent. If the Shortcut is higher, set the Source filter in step 3.

Errors: 401 means the key is wrong or revoked (make a new one). 400 gives a plain message about the data. 429 means too many runs in a minute.

## Run it automatically (Automation tab)
Create an automation and choose one (or more):
- "Alarm" > "Is Stopped": runs when you dismiss your morning alarm. The phone is unlocked then.
- "App" > Daily Assistant > "Is Opened".
- "Charger" > "Is Connected".
Turn off "Ask Before Running" so it runs by itself (iOS may still ask once).

## If it stops
The app shows a warning on Steps and in Settings when no steps arrived for 3 days. Open the Shortcut once; it sends the last 7 days.

## Privacy
The key can only send step totals. Only a hash of it is stored; revoke it any time in Settings. Step values are never written to logs, error reports or notifications.

## History import: how the totals are worked out
iPhone and Apple Watch (and sometimes other apps) record the same walking, so adding up every record overcounts. The import reads the file on the phone and, for every minute of every day, uses the highest-priority source that recorded steps in that minute (Watch first, then iPhone, then others; two sources of the same kind take the larger value). Records that cross midnight are split by minute, and each record uses its own local date and time zone. The screen also computes three other methods (per hour, busiest source, plain sum). You type the Health app's step count for 4 days and the screen picks the method that matches best. Only daily totals are uploaded.
