import { DonorsRepository } from "../../../../db/repositories/donors.repository";
import { RecurringDonationsRepository } from "../../../../db/repositories/recurring-donations.repository";

interface DonorInput {
  firstName?: string | null;
  lastName?: string | null;
  email: string;
  idCode?: string | null;
  /** The donation form's newsletter box, if it had one */
  newsletter?: boolean;
}

/**
 * A new donor's newsletter setting: off, when the donation form asked and
 * the box was left unticked. That's only a "no" for an address new to us:
 * one we know keeps its setting (DonorsRepository.create). A "yes" waits
 * for the money (applyNewsletterChoice).
 */
const newsletterOf = ({ newsletter }: DonorInput) =>
  newsletter === false
    ? { newsletter: false, newsletterSource: "donation" }
    : {};

// Knex connection type for raw queries on the Strapi DB

const donorsRepo = new DonorsRepository();
const recurringDonationsRepo = new RecurringDonationsRepository();

export default () => ({
  async findDonor(idCode: string) {
    const existingDonor = await donorsRepo.findByIdCode(idCode);

    if (existingDonor) {
      return existingDonor;
    }

    const recurringDonation =
      await recurringDonationsRepo.findByCompanyCode(idCode);

    if (recurringDonation) {
      return donorsRepo.findById(recurringDonation.donorId);
    }

    return null;
  },

  async findDonorByEmail(email: string) {
    return donorsRepo.findByEmail(email);
  },

  // These two are the only entry points the public donate flow uses to turn
  // a submitted name/email/idCode into a donor row, and deliberately never
  // update an *existing* match's contact fields — only set them at creation.
  // idCode and email are semi-public and this form is unauthenticated, so
  // updating a matched donor's name/email from the submission (even only to
  // fill in a currently-blank field) would let anyone who knows a donor's ID
  // code or email redirect their contact info, or their tax-reporting
  // identity, to themselves. There is currently no path anywhere in the
  // system — public or admin — to correct a donor's stale email; that gap
  // needs its own deliberate, verified fix, not a reopening of this one.
  async findOrCreateDonor(donor: DonorInput) {
    const donorEntry = await this.findDonor(donor.idCode ?? "");

    if (donorEntry) return donorEntry;

    return donorsRepo.create({
      firstName: donor.firstName,
      lastName: donor.lastName,
      email: donor.email,
      idCode: donor.idCode,
      ...newsletterOf(donor),
    });
  },

  async findOrCreateDonorByEmail(donor: DonorInput) {
    const donorEntry = await this.findDonorByEmail(donor.email);

    if (donorEntry) return donorEntry;

    return donorsRepo.create({
      firstName: donor.firstName,
      lastName: donor.lastName,
      email: donor.email,
      ...newsletterOf(donor),
    });
  },

  // A "yes" to the newsletter from the donation form, once its donation is
  // paid, for the donor's address. Nothing when the form didn't ask; see
  // setNewsletter for when it doesn't count.
  async applyNewsletterChoice(donorId: number, newsletter: boolean | null) {
    if (typeof newsletter !== "boolean") return;
    await donorsRepo.setNewsletter(donorId, newsletter);
  },

  async donorsWithFinalizedDonationCount() {
    const connection = strapi.db.connection;
    const result = await connection.raw(
      `SELECT COUNT(DISTINCT donations_donor_links.donor_id)
       FROM donations
       JOIN donations_donor_links ON donations.id = donations_donor_links.donation_id
       JOIN donors ON donations_donor_links.donor_id = donors.id
       WHERE donations.finalized = true`,
    );
    return Number(result.rows[0]?.count);
  },
});
