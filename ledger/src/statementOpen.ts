/** The opening balance carried from the last statement checked: what's owed on a card or loan is shown as a positive
 *  amount, but checking and savings keep their sign, so an overdrawn account starts below zero as it ended. */
const OWED = ['credit', 'auto', 'mortgage', 'loan'];
export const carriedOpening = (type: string, closing: number) => (OWED.includes(type) ? Math.abs(closing) : closing).toFixed(2);
