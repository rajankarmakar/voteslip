import type { SlipText } from "@/lib/validation/slip";
import { SLIP_LIMITS } from "@/lib/validation/slip";

/** The slip's typed lines and slips per page. Used by settings (defaults) and each list. */
export function SlipTextFields({ initial }: { initial: SlipText }) {
  return (
    <>
      <label className="lbl">
        শিরোনাম (প্রথম লাইন)
        <input className="in" type="text" name="slipLine1" maxLength={SLIP_LIMITS.line1} defaultValue={initial.slipLine1} />
      </label>
      <label className="lbl">
        দ্বিতীয় লাইন
        <input className="in" type="text" name="slipLine2" maxLength={SLIP_LIMITS.line2} defaultValue={initial.slipLine2} />
      </label>
      <label className="lbl">
        নিচের লাইন (তৈরি করেছে)
        <input className="in" type="text" name="slipFooter" maxLength={SLIP_LIMITS.footer} defaultValue={initial.slipFooter} />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="lbl">প্রতি পাতায়</legend>
        <div className="flex gap-4">
          {([6, 4] as const).map((n) => (
            <label key={n} className="flex items-center gap-2">
              <input type="radio" name="perPage" value={n} defaultChecked={initial.perPage === n} />
              {n === 6 ? "৬টি" : "৪টি"}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
