export const policies = [
  {id:'pro-refunds', tier:'Pro', intent:'refund', terms:'refund refunds limit reimbursement money back duplicate charge billing payment invoice', limit:50,
    content:'Active Pro accounts can receive one simulated refund of up to $50 against the demo invoice. Larger or repeat requests go to a human reviewer.'},
  {id:'starter-refunds', tier:'Starter', intent:'refund', terms:'refund refunds limit reimbursement money back duplicate charge billing payment invoice', limit:15,
    content:'Active Starter accounts can receive one simulated refund of up to $15 against the demo invoice. Larger or repeat requests go to a human reviewer.'},
  {id:'sign-in', tier:'all', intent:'access', terms:'login sign in password reset locked access credentials account link expired',
    expiredLink:'Request a new password reset link from the sign-in screen. Open the most recent reset email and check your spam folder if it does not arrive.',
    content:'Open the sign-in screen and select Forgot password. Use the most recent reset email and check your spam folder. If the reset link is expired, request a new link.'},
  {id:'pro-contract', tier:'Pro', intent:'contract', terms:'subscription contract cancel cancellation renewal renew plan',
    content:'Pro contracts can be scheduled to end at the next renewal. A support specialist must review early termination requests.'},
  {id:'starter-contract', tier:'Starter', intent:'contract', terms:'subscription contract cancel cancellation renewal renew plan',
    content:'Starter subscriptions can be cancelled from Billing settings. Access continues until the end of the current billing period.'}
]
