import { subProcessors } from "../config";
import { Val } from "../placeholder";

export function SubProcessors() {
  return (
    <article className="space-y-4">
      <h1 className="text-3xl font-semibold tracking-tight">Sub-processors</h1>
      <p>
        These companies process personal data on our behalf to run Tillflow POS. We tell account
        owners at least 30 days before adding or replacing one.
      </p>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Sub-processor list">
        <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
          <caption className="sr-only">Sub-processors, what they do and where</caption>
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-2 pr-3">
                Name
              </th>
              <th scope="col" className="py-2 pr-3">
                What they do
              </th>
              <th scope="col" className="py-2 pr-3">
                Data
              </th>
              <th scope="col" className="py-2">
                Location
              </th>
            </tr>
          </thead>
          <tbody>
            {subProcessors.map((s) => (
              <tr key={s.name} className="border-b align-top">
                <th scope="row" className="py-2 pr-3 font-medium">
                  {s.name}
                </th>
                <td className="py-2 pr-3">
                  {s.purpose}
                  {s.note ? <p className="mt-1 italic">{s.note}</p> : null}
                </td>
                <td className="py-2 pr-3">
                  <Val>{s.data}</Val>
                </td>
                <td className="py-2">
                  <Val>{s.location}</Val>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
