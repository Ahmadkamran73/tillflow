import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import Home from "@/app/page";

it("renders the home page with the product name and the sign-up link", () => {
  render(<Home />);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("keeps selling");
  expect(screen.getByRole("link", { name: "Tillflow POS" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Start free trial" })).toBeInTheDocument();
});
