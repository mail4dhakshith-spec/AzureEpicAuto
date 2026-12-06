import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMaintenanceWhatsAppMessage } from './maintenanceWhatsAppMessage.js';

test('formats quarterly WhatsApp reminders with payment details and a secure password prompt', () => {
  const message = buildMaintenanceWhatsAppMessage({
    ownerName: 'Vigneshkumar C',
    mobileNumber: '9876543210',
    phase: 'Phase 3',
    plotNumber: 'C-14',
    financialYear: '2026-27',
    quarter: 'Q3',
    amount: '₹1,500',
    status: 'Pending',
  });

  assert.equal(message, `Dear Vigneshkumar C,

Greetings from SSN Treasury!

This is a gentle reminder regarding your quarterly maintenance payment.

📋 Maintenance Details
• Financial Year: 2026–27
• Quarter: Q3 (October–December)
• Phase: Phase 3
• Plot Number: C-14
• Amount: ₹1,500
• Status: Pending

💳 Payment Details
• GPay / PhonePe / Paytm: 7806997022
• UPI ID: 7806997022@upi

📲 Payment Confirmation

Once the payment is completed, kindly upload your payment screenshot or receipt on the My Maintenance page of the SSN Treasury Portal.

🔗 https://ssnowa.in/

Login Credentials:
• Username: 9876543210
• Password: 9876543210

For security purposes, please change your password after your first login.

If you have already paid, kindly upload your payment evidence for verification.

Please feel free to contact us if you need any assistance.

Thank you for your cooperation and continued support.

Regards,
SSN Treasury Team`);
  assert.equal(message.includes('Default Password'), false);
});
