# PathQoS demo flow

The route through the app, what to click, and which numbers to point at. Not a script: the story beat for each stop is one line, say it in your own words.

**The story in one line:** one download freezes every call in the house. PathQoS keeps calls and games instant, and it checks every change it makes, so it can't make things worse.

Total: about 12 to 15 minutes. Shorter version at the end.

---

## 0. Before you start (off camera)

- Backend running in WSL as root, CAKE module loaded:
  `wsl -d Ubuntu-24.04 -u root -- insmod /lib/modules/extra/sch_cake.ko` (needed after every WSL restart).
- Dashboard running on `http://localhost:3000`.
- Open `/dashboard` once and check the status pill (top right) shows a **green dot**, not "Offline".
- Set the mode to **PathQoS**: `/dashboard#controls` → **Control mode** → PathQoS.
- Set the line back to **50 Mbps**: `/dashboard#controls` → **Line and faults** → 50.
- Browser zoom 100 %, window wide (1440 px or more) so the dock sidebar shows.
- Leave one tab on `/` (landing) and start from there.

---

## 1. The problem: landing page `/`

| Where | Do | Point at | Story |
|---|---|---|---|
| Top of `/` | Nothing yet. Let the hero load. | The pill above the headline: **"Controller live · ~10 ms right now"**. | "This number is live from the router, not a slide." |
| Hero chart (black card) | Click **Without**, wait 3 s, then **With PathQoS**. | Without: red line, **~150–300 ms**, badge **Frozen video**. With: green, **~10 ms**, **Smooth**. Orange line = **Calls start to break**. | The whole product in one toggle. |
| Scroll to the numbers strip | Just scroll. | **16× lower call delay**, **MOS 4.37** (from 1.02), **17× lower game lag**, **0.07 s** to undo a bad change. | "Measured on a testbed, numbers come later." |
| **The problem** section | Leave on **Without**, then click **With PathQoS**. | Queue boxes: the red **CALL** packet stuck behind the download. With PathQoS the queue empties and CALL jumps to the front. Stats: **168 ms → 10.6 ms**, **1.02 → 4.37 / 5**, download **Kept**. | Bufferbloat explained without the word. |
| **How it works** | Hover each step left to right. | Measure → Classify → Shape → Verify. | "A loop, every second. Verify is what's new." |
| **Results** (black band) | Scroll until the bars grow. | Video call **168 vs 10.6**, game **339 vs 20.3**, worst call spike **1360 vs 758**. | Same line, same load. |
| Nav | Click **Open live dashboard**. | | "Let's watch it happen." |

---

## 2. Live proof: `/dashboard`

### 2a. Orientation: `/dashboard#overview` (30 s)

- **Sidebar dock** (left): five pages. Hover to show names. The dot marks where you are.
- **Status pill** (top right): hover it to open. Point at **Line 50 Mbps**, **Estimate**, **Shaper**, **Delay**. Say: "the controller estimates the line, then sets the shaper just under it."
- **Right now** card: big word **Responsive**, delay **~10 ms**, mode **PathQoS**.
- **Capacity** and **Delay** charts: everything flat and calm. This is the baseline.

### 2b. Break it with a download: `/dashboard#controls`

1. **Control mode** → select **FIFO** (no shaping). Wait for the restart (a few seconds).
2. **Run a scenario** → **Download + call** (`s1_iso_call`, 60 s) → Run.
3. Status pill shows a **progress ring %**. Switch to `#overview`.
4. Point at the **Delay** chart: the call line climbs far above the **call deadline 100 ms** red line. **Right now** turns bad.

Story: "This is every home router today."

### 2c. Same test, with PathQoS

1. Back to `#controls` → **Control mode** → **PathQoS**.
2. Run **Download + call** again.
3. `#overview` → Delay stays near **~10 ms**, under the red line, while **Download throughput** is still high.

Story: "Same download. The call never notices."

### 2d. The line drops: `#controls` → **Line and faults**

1. While on PathQoS, set the line **50 → 20 Mbps**.
2. `#overview` → **Capacity** chart: the **Estimate** and **Shaper** lines follow the line down within seconds. Status pill: **Line 20**, Shaper drops under it.
3. Set it back to **50**. Watch the estimate climb back.

Story: "It measures the real line, so it adapts when the ISP has a bad evening." (Recorded: recovery **3.17 s**; FIFO never recovered.)

### 2e. Priority on demand: `/dashboard#leases`

1. **Intent leases** → Goal **work-call** → TTL **15** min → grant it to the laptop / call device.
2. The tab badge counts the lease. Point at the lease row and its countdown.
3. **Verification and recovery** card: the resulting shaper change goes **snapshot → apply → read back → verify → commit**.

Story: "Ask for priority for a time, it expires by itself. Nothing permanent changes."

### 2f. Traffic it sees: `/dashboard#traffic`

- **Flows** table: each connection with its class (**call / gaming / streaming / bulk**) and **confidence**. Low-confidence flows fall back to safe defaults.
- **Download allocation**: guaranteed rate per class.

Story: "It recognises what the traffic is, with an ML classifier, without reading the content."

---

## 3. Safety: `/policy` and faults

### 3a. `/policy`

- **Plan in force**: what the kernel is enforcing now, *read back*, not assumed.
- **Set the shaper by hand**: type a rate (for example **80**), apply. Point at the three steps under it: **Shield check → Apply and read back → Verify or roll back**.
- **Change history**: your change appears as its own row with its outcome.
- **Kernel state** and **Commands run by the restricted adapter**: "it can only run these commands, nothing else."

### 3b. Break it on purpose: `/dashboard#controls` → **Line and faults**

Do them in this order, glance at `/policy` **Change history** or `/events` after each:

| Button | Expect | Recorded number |
|---|---|---|
| **Invalid rate** | Rejected by the shield, never applied. | n/a |
| **Bad rate** (run a scenario first so there is load) | Applied, verification fails, **rolled back**. | detected **2.00 s**, restored **0.07 s** |
| **Kill controller** | Status pill goes red briefly, watchdog restores a safe state and restarts it. | safe state in **1.56 s** |

Story: "An adaptive controller that can fail safely. That's the difference from a clever script."

---

## 4. The evidence: `/experiments`

- **Key findings** (top): read the headline numbers only.
- **Results by scenario**: one bar per mode, FIFO → Static CAKE → Adaptive CAKE → Rules → PathQoS. Point at the call-delay bar for **Download + call**: **168 → 10.6 ms**. Then **TVs + gaming**: game RTT **339 → 20.3 ms**, while the slowest TV still gets **10.6 Mbps** (vs 9.12), so nobody paid for it.
- **Classifier: ML vs rules**: macro-F1 **0.96 vs 0.55**.
- **A/A noise band**: identical runs wobble only **~0.036 ms**, so the differences above are real.
- **Fault recovery**: the 2.00 s / 0.07 s / 1.56 s numbers from section 3.
- **Replay a recorded run**: pick **Line drop** + **FIFO**, then + **PathQoS**, to show the 1360 vs 758 ms worst spike side by side.

Story: "Five modes, paired seeds, medians. The live demo wasn't a lucky run."

---

## 5. Under the hood (only if asked): `/system` and `/events`

- `/system#testbed`: **How the network is wired**: Home network → **PathQoS router** → **ISP line** → Internet, with packets flowing. "A real Linux network built in namespaces on this laptop, not a simulation."
- `/system#health`: **Kernel modules and tools** all green, **Host** CPU.
- `/system#settings`: tunable parameters, every value validated by the backend. Don't change anything live.
- `/events`: append-only log in SQLite, click a row to show the full detail. "Every decision is auditable."

---

## 6. Close: back to `/`

Scroll to **See it hold the line, live.** Stop there.

Story: "Calls that never freeze, and a controller that proves each change before it keeps it."

---

## Short version (5 minutes)

1. `/` hero toggle Without → With (30 s).
2. `/dashboard#controls`: FIFO + **Download + call**, show the Delay chart spike (1.5 min).
3. Switch to PathQoS, run it again, flat line (1.5 min).
4. **Bad rate** fault → rolled back in 0.07 s, show it in `/policy` **Change history** (1 min).
5. `/experiments` **Key findings**, then close (30 s).

## If something goes wrong

- Pill says **Offline**: the backend is down. Restart it in WSL; the page reconnects by itself.
- Scenario fails with a CAKE error: rerun the `insmod` line from step 0.
- A chart looks empty: it fills over 90 s; switch to the recorded run in `/experiments` → **Replay a recorded run**.
