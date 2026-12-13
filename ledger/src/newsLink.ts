/**
 * Where About in the menu goes. While it carries the "something new" dot it opens What's new itself, so the dot
 * leads to what it is about: before, About opened on its list of topics with nothing pointing at What's new, and
 * the dot could clear without the person ever seeing what was new (reported on a Mac and a phone).
 */
export const aboutLink = (unseen: number) => (unseen > 0 ? '#about/updates' : '#about');
