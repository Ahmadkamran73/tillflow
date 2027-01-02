export const categoriesEnIE = {
  "categories.title": "Categories and VAT",
  "categories.manage": "Categories and VAT",
  "categories.back": "Back to categories",
  "categories.backProducts": "Back to products",
  "categories.add": "Add category",
  "categories.edit": "Edit category",
  "categories.intro":
    "Give each category its VAT rate and its products follow it. One product can still have its own rate: set it on the product.",
  "categories.advice":
    "Recommended rates are a starting point. Check them with your accountant. A new rate applies to sales made after a till has updated, so finish open tables and parked sales first. Past receipts do not change.",
  "categories.col.name": "Category",
  "categories.col.vat": "VAT rate",
  "categories.col.recommended": "Recommended",
  "categories.col.products": "Products",
  "categories.notSet": "Set on each product",
  "categories.noRecommendation": "No recommendation",
  "categories.perProduct": "Per product",
  "categories.takeaway": "{rate}, take-away {away}",
  "categories.list": "List of categories",
  "categories.vatOff":
    "Your business is set as not registered for VAT, so no VAT is charged now. These rates apply once you are registered.",
  "categories.ownRate": "{n} of {total} with their own rate",
  "categories.none": "No categories yet.",
  "categories.notReady": "This page is being updated. Please try again in a few minutes.",
  "categories.useRecommended": "Use the recommended rates",
  "categories.useRecommendedBody":
    "Sets these categories, which have no rate yet: {names}. Products keep the rate they have now.",
  "categories.recommendedDone": "Recommended rates saved.",
  "categories.recommendedFailed":
    "We could not save every rate. Check the list below and try again.",

  "categories.field.name": "Name",
  "categories.field.colour": "Colour on the till",
  "categories.field.vat": "VAT rate",
  "categories.field.takeaway": "VAT rate when taken away",
  "categories.recommend": "We recommend {rate}.",
  "categories.recommendUse": "Use {rate}",
  "categories.applyAll": "Also change the products here that have their own rate (products: {n})",
  "categories.followNote": "Products that follow this category: {n}. They change with it.",
  "categories.save": "Save category",
  "categories.saving": "Saving…",
  "categories.saved": "Category saved. Products that changed rate: {n}.",
  "categories.removed": "Category removed.",
  "categories.remove": "Remove this category",
  "categories.removeBody": "The category goes from the till. Past sales are not changed.",
  "categories.removeConfirm": "Yes, remove category",
  "categories.removeInUse":
    "This category still has products, or is part of an import you can still undo. Move its products to another category first.",
  "categories.err.name": "Enter a name of up to 60 characters.",
  "categories.err.nameTaken": "You already have a category with this name.",
  "categories.err.colour": "Choose a colour.",
  "categories.err.paused": "Your account is read-only, so this could not be saved.",
  "categories.err.generic": "We could not save the category. Please try again.",

  "categories.hint.drinks":
    "Milk, tea and coffee have other rates than soft drinks. Give those products their own rate.",
  "categories.hint.grocery":
    "Most basic food is 0%, cakes and plain biscuits are usually 13.5%, and sweets, crisps, ice cream and soft drinks are 23%. Set the rate on each product.",
  "categories.hint.repairs":
    "Repair work and parts can have different rates. Ask your accountant, then set the rate on each product.",
  "categories.hint.kids":
    "0% is only for children's clothes in sizes for under 11s. Add larger sizes as a separate product with its own rate, normally 23%.",
  "categories.hint.shoes":
    "Only children's shoes in small sizes can be 0%. Add those as separate products with their own rate.",
  "categories.hint.food":
    "Cold take-away food is usually 0%. Give those products their own take-away rate.",
  "categories.hint.bakery":
    "Taken away, bread is usually 0% and cakes 13.5%. Eaten in, both are 9%. Set the rates on each product.",
} as const;
