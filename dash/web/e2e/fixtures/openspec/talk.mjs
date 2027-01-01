// talk.mjs: a talk with the Writer of OpenSpec that is played, with no model: what the person asks for, and what the stand-in
// for their AI (e2e/fakeharness) says and does with the chat's tools in its turns. In the first one it begins the change and
// asks two things, in the second it writes the rest from the answers, and in the third it goes through two comments.
export const WORDS = 'People can only send back a whole order. They want to keep one shirt and send the other back.'
export const NAME = 'send-back-a-part'
export const BEGINS = [
  { tool: 'openspec__changes', input: {} },
  { tool: 'openspec__rules', input: { file: 'proposal' } },
  { say: 'The spec `orders` lets a person cancel an order until it is sent, and says nothing of sending back a part. I write down why, and what will be different.' },
  { tool: 'openspec__write', input: { change: NAME, file: 'proposal.md', text: '# Proposal\n\n## Why\n\nPeople order two shirts to try them, and can only send both back. They write a mail instead, and somebody works out by hand what they get back.\n\n## What Changes\n\n- A person picks the things of an order that they send back.\n- They see at once what they get back for them.\n- The rest of the order stays as it is.\n\n## Out of Scope\n\nChanging one size for another.\n\n## Impact\n\n- Specs: `orders`, and a new one, `returns`\n- Code: `src/orders.ts`\n' } },
  { tool: 'openspec__rules', input: { file: 'specs', change: NAME } },
  { tool: 'openspec__requirement', input: { change: NAME, spec: 'returns', name: 'Sending back a part', purpose: 'How things come back to the shop, and what a person gets for them.', text: 'The system SHALL let a person send back single things of an order within 30 days after it came.', scenarios: [{ name: 'One of two shirts', when: 'a person picks 1 of the 2 shirts of an order that came 5 days ago', then: 'the return holds 1 shirt\nthe order still holds the other' }, { name: 'Too late', when: 'a person picks a thing of an order that came 31 days ago', then: 'the page says that the 30 days are over' }] } },
  { tool: 'openspec__requirement', input: { change: NAME, spec: 'orders', name: 'Cancelling an order', text: 'The system SHALL let a person cancel an order until it is sent, and send back things of it afterwards.', scenarios: [{ name: 'Sent already', when: 'a person cancels an order that is on its way', then: 'the page offers to send things of it back' }] } },
  { tool: 'openspec__ask', input: { change: NAME, questions: [{ question: 'Who pays the way back of a part?', about: 'Today the shop pays it for a whole order.', spec: 'returns', options: [{ title: 'The person', about: '4.90 is taken off what they get back.' }, { title: 'The shop', about: 'They get back the full price of what they send.' }, { title: 'The shop, from 50.00 on', about: 'Below that the person pays 4.90.' }] }, { question: 'Does a code for a discount count for what stays?', spec: 'orders', options: [{ title: 'Yes, as before', about: 'What goes back is worth its price less its part of the discount.' }, { title: 'Only if the rest is worth enough', about: 'The code’s own limit is looked at again.' }] }] } },
  { say: 'The proposal and two requirements are on the page. I took it that the 30 days count from the day that the parcel came.\n\nTwo things are yours to decide before I write what somebody gets back.' },
]
export const GOES_ON = [
  { say: 'The person pays then, and a code counts as before. I write that down.' },
  { tool: 'openspec__requirement', input: { change: NAME, spec: 'returns', name: 'What one gets back', text: 'The system SHALL pay back the price of the things that were sent back, less their part of a discount and 4.90 for the way.', scenarios: [{ name: 'A shirt without a code', when: 'a shirt of 20.00 is sent back', then: '15.10 is paid back' }, { name: 'A shirt with a code', given: 'an order of 2 shirts of 20.00 with a code of 10%', when: 'one of them is sent back', then: '13.10 is paid back' }, { name: 'Worth less than the way', when: 'a pair of socks of 4.00 is sent back', then: 'nothing is paid back, and the page says so before it is sent' }] } },
  { tool: 'openspec__rules', input: { file: 'tasks', change: NAME } },
  { tool: 'openspec__write', input: { change: NAME, file: 'tasks.md', text: '# Tasks\n\n## 1. The return\n\n- [ ] 1.1 Keep which things of an order go back, with a test for “One of two shirts”\n- [ ] 1.2 Refuse what came more than 30 days ago, with a test for “Too late”\n- [ ] 1.3 Work out what is paid back, with a test for each of its three cases\n\n## 2. The page of an order\n\n- [ ] 2.1 Offer to send things back once an order is on its way\n- [ ] 2.2 Show what one gets back before they send it\n' } },
  { tool: 'openspec__check', input: { change: NAME } },
  { say: 'The change is whole: three requirements and five tasks, and OpenSpec has nothing against it. I took it that nobody pays extra when the way costs more than the thing. **Build it** on the page hands it to a run.' },
]
export const ANSWERS = [
  { tool: 'openspec__comments', input: { change: NAME } },
  { tool: 'openspec__requirement', input: { change: NAME, spec: 'returns', name: 'What one gets back', text: 'The system SHALL pay back the price of the things that were sent back, less their part of a discount and 4.90 for the way, and round the sum once, to cents.' } },
  { tool: 'openspec__answer', input: { change: NAME, comment: 1, text: 'It is rounded once now, at the end.' } },
  { tool: 'openspec__answer', input: { change: NAME, comment: 2, text: 'It stays as it is: a code is the only discount that the shop has.' } },
  { say: 'Both are answered.' },
]
