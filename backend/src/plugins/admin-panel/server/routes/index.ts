import donation from "./donation";
import donor from "./donor";
import recurringDonation from "./recurringDonation";
import transfer from "./transfer";
import organization from "./organization";
import dashboard from "./dashboard";
import statement from "./statement";
import bankTransaction from "./bankTransaction";
import bankTransactionFile from "./bankTransactionFile";
import emailCampaign from "./emailCampaign";
import gift from "./gift";

export default {
  "statement-router": {
    type: "content-api",
    routes: statement.routes,
  },
  "bank-transaction-router": {
    type: "content-api",
    routes: bankTransaction.routes,
  },
  "bank-transaction-file-router": {
    type: "content-api",
    routes: bankTransactionFile.routes,
  },
  "donation-router": {
    type: "content-api",
    routes: donation.routes,
  },
  "donor-router": {
    type: "content-api",
    routes: donor.routes,
  },
  "recurring-donation-router": {
    type: "content-api",
    routes: recurringDonation.routes,
  },
  "transfer-router": {
    type: "content-api",
    routes: transfer.routes,
  },
  "organization-router": {
    type: "content-api",
    routes: organization.routes,
  },
  "dashboard-router": {
    type: "content-api",
    routes: dashboard.routes,
  },
  "email-campaign-router": {
    type: "content-api",
    routes: emailCampaign.routes,
  },
  "gift-router": {
    type: "content-api",
    routes: gift.routes,
  },
};
