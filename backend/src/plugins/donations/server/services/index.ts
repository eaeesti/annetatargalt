import donation from "./donation";
import donor from "./donor";
import gift from "./gift";
import organizationDonation from "./organization-donation";
import organizationRecurringDonation from "./organization-recurring-donation";

export default {
  donation,
  donor,
  gift,
  "organization-donation": organizationDonation,
  "organization-recurring-donation": organizationRecurringDonation,
};
