import { cookieRegistry } from "@/lib/consent/categories";

export function Cookies() {
  return (
    <article className="space-y-4 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold">
      <h1 className="text-3xl font-semibold tracking-tight">Cookie policy</h1>
      <p>
        Tillflow POS uses only cookies and similar storage that are strictly necessary to run the
        service. We do not use advertising or analytics cookies, so there is nothing to opt in to.
        If we ever add a non-essential cookie we will ask first and list it here.
      </p>
      <h2>What we set</h2>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Cookie list">
        <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
          <caption className="sr-only">Cookies and storage we use</caption>
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-2 pr-3">
                Name
              </th>
              <th scope="col" className="py-2 pr-3">
                Purpose
              </th>
              <th scope="col" className="py-2 pr-3">
                Lasts
              </th>
              <th scope="col" className="py-2">
                Type
              </th>
            </tr>
          </thead>
          <tbody>
            {cookieRegistry.map((c) => (
              <tr key={c.name} className="border-b align-top">
                <th scope="row" className="py-2 pr-3 font-mono font-normal">
                  {c.name}
                </th>
                <td className="py-2 pr-3">{c.purpose}</td>
                <td className="py-2 pr-3">{c.lasts}</td>
                <td className="py-2">{c.category === "essential" ? "Essential" : c.category}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        The register also keeps the product catalogue and unsent sales in your browser&apos;s
        IndexedDB so it can work offline. This is essential to the service and is not shared.
      </p>
    </article>
  );
}
