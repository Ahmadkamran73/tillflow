import { company } from "../config";
import { Val } from "../placeholder";

export function Accessibility() {
  return (
    <article className="space-y-4 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6">
      <h1 className="text-3xl font-semibold tracking-tight">Accessibility statement</h1>
      <p>
        <Val>{company.legalName}</Val> wants Tillflow POS to be usable by everyone. We aim to meet
        WCAG 2.2 level AA, as the European Accessibility Act (S.I. 636/2023) expects.
      </p>
      <h2>What we do</h2>
      <ul>
        <li>
          Every screen is built with keyboard use, visible focus, labelled fields and clear error
          messages in mind.
        </li>
        <li>
          Colour is never the only signal; contrast of our colour pairs is checked by a script.
        </li>
        <li>Register touch targets are at least 48 by 48 pixels.</li>
        <li>Automated accessibility checks run on key pages.</li>
      </ul>
      <h2>Known gaps</h2>
      <ul>
        <li>
          A full pass with screen readers (NVDA, VoiceOver) has not yet been completed. We will
          update this statement when it has.
        </li>
        <li>
          Some tables and dialogs may still have minor issues at 200% zoom or 320 px width that we
          are checking.
        </li>
        <li>
          On some forms an error message is not yet tied to the field it is about, and a few changes
          on screen may not be announced by a screen reader.
        </li>
        <li>
          On the till, some buttons that cannot be used at that moment do not look different, and on
          a short or heavily zoomed screen the Pay button may be partly out of view.
        </li>
        <li>
          Receipt and kitchen-ticket printing depend on the shop&apos;s printer and are outside the
          web page.
        </li>
      </ul>
      <h2>Tell us about a problem</h2>
      <p>
        Email <Val>{company.supportEmail}</Val> and tell us the page and what went wrong. We aim to
        reply within five working days. If you are not satisfied, you can complain to the
        Competition and Consumer Protection Commission (CCPC), which enforces the Act in Ireland.
      </p>
    </article>
  );
}
