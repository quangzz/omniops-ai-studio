/**
 * Dịch vụ gửi Email đính kèm file CSV báo cáo (v3.0 — 3 tầng ưu tiên):
 * - Chế độ 1 (Gmail OAuth2 REST API): Tự động dùng Google OAuth2 Refresh Token gửi trực tiếp qua Gmail API
 * - Chế độ 2 (Production SMTP): Gửi thật qua nodemailer nếu có SMTP_HOST/SMTP_USER/SMTP_PASS hoặc smtpOverride
 * - Chế độ 3 (Demo-Safe RFC-2822 .EML Dispatch): Đóng gói file `.eml` hoàn chỉnh có ĐÍNH KÈM SẴN CSV Base64
 */

import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { REPORTS_DIR } from './data-store.js';
import { getRawConnectorConfig } from './connectors/connector-manager.js';
import { isGmailOAuthConfigured, sendRawEmailViaGmailOAuth2 } from './connectors/gmail-oauth-connector.js';

function getLatestCsvBuffer(explicitCsvText, explicitFileName) {
  if (explicitCsvText) {
    return {
      fileName: explicitFileName || 'Bao_Cao_OmniOps.csv',
      buffer: Buffer.from(explicitCsvText, 'utf8'),
    };
  }
  const latestPath = path.join(REPORTS_DIR, 'Bao_Cao_Van_Hanh_Moi_Nhat.csv');
  if (fs.existsSync(latestPath)) {
    return {
      fileName: explicitFileName || 'Bao_Cao_Van_Hanh_Moi_Nhat.csv',
      buffer: fs.readFileSync(latestPath),
    };
  }
  return {
    fileName: 'Bao_Cao_OmniOps.csv',
    buffer: Buffer.from('\uFEFFThông báo\r\nChưa có file CSV báo cáo mới nhất', 'utf8'),
  };
}

/** Biên dịch gói thư MIME RFC-2822 đính kèm CSV để dùng chung cho Gmail OAuth2 & .eml */
async function compileRfc2822Email({ fromEmail, toEmail, subject, note, attachment }) {
  const streamTransport = nodemailer.createTransport({
    streamTransport: true,
    newline: 'windows',
    buffer: true,
  });
  return streamTransport.sendMail({
    from: `"OmniOps AI Studio" <${fromEmail}>`,
    to: toEmail,
    subject,
    text: note,
    attachments: [
      {
        filename: attachment.fileName,
        content: attachment.buffer,
        contentType: 'text/csv; charset=utf-8',
      },
    ],
  });
}

/** Gửi email kèm file CSV báo cáo */
export async function dispatchCsvReportEmail({ toEmail, subject, note, csvText, csvFileName, smtpOverride }) {
  const cleanTo = String(toEmail || '').trim();
  if (!cleanTo || !cleanTo.includes('@')) {
    throw new Error('Địa chỉ Email người nhận không hợp lệ.');
  }

  const finalSubject = String(subject || 'Báo cáo tự động từ OmniOps AI Studio (kèm file CSV)').trim();
  const finalNote = String(
    note || 'Kính gửi Anh/Chị,\n\nĐính kèm file CSV báo cáo tự động được tổng hợp bởi hệ thống Multi-Agent OmniOps AI Studio.\n\nTrân trọng!'
  ).trim();

  const attachment = getLatestCsvBuffer(csvText, csvFileName);

  // Ưu tiên 1: Gmail OAuth2 REST API (nếu không truyền smtpOverride và đã cấu hình OAuth2)
  const gmailCfg = getRawConnectorConfig('gmail_oauth2');
  if (!smtpOverride?.user && isGmailOAuthConfigured(gmailCfg)) {
    const senderEmail = gmailCfg.senderEmail || process.env.GMAIL_OAUTH_SENDER || 'quangsicmedia@gmail.com';
    console.log('[DEBUG][email-service] Đang gửi Email qua Gmail OAuth2 API -> to:', cleanTo);
    const compiled = await compileRfc2822Email({
      fromEmail: senderEmail,
      toEmail: cleanTo,
      subject: finalSubject,
      note: finalNote,
      attachment,
    });
    const sent = await sendRawEmailViaGmailOAuth2({ rawMimeBuffer: compiled.message, config: gmailCfg });
    return {
      ok: true,
      deliveryMode: 'GMAIL_OAUTH2',
      messageId: sent.messageId,
      toEmail: cleanTo,
      attachmentName: attachment.fileName,
      attachmentBytes: attachment.buffer.length,
      message: `Đã gửi Email THẬT qua Gmail OAuth2 REST API kèm file ${attachment.fileName} tới ${cleanTo}!`,
    };
  }

  // Ưu tiên 2: Cấu hình SMTP thực tế từ .env hoặc form cấu hình tạm
  const smtpHost = smtpOverride?.host || process.env.SMTP_HOST || '';
  const smtpPort = Number(smtpOverride?.port || process.env.SMTP_PORT || 465);
  const smtpUser = smtpOverride?.user || process.env.SMTP_USER || '';
  const smtpPass = smtpOverride?.pass || process.env.SMTP_PASS || '';

  if (smtpHost && smtpUser && smtpPass) {
    console.log('[DEBUG][email-service] Đang gửi Email thực qua SMTP:', smtpHost, '-> to:', cleanTo);
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });

    const info = await transporter.sendMail({
      from: `"OmniOps AI Studio" <${smtpUser}>`,
      to: cleanTo,
      subject: finalSubject,
      text: finalNote,
      attachments: [
        {
          filename: attachment.fileName,
          content: attachment.buffer,
          contentType: 'text/csv; charset=utf-8',
        },
      ],
    });

    return {
      ok: true,
      deliveryMode: 'REAL_SMTP',
      messageId: info.messageId,
      toEmail: cleanTo,
      attachmentName: attachment.fileName,
      attachmentBytes: attachment.buffer.length,
      message: `Đã gửi Email THẬT đính kèm file ${attachment.fileName} tới ${cleanTo} thành công!`,
    };
  }

  // Ưu tiên 3: Đóng gói thư chuẩn RFC-2822 (.eml) kèm CSV Base64 thật để demo không bao giờ lỗi
  console.log('[DEBUG][email-service] Chưa cấu hình Gmail OAuth2/SMTP -> đóng gói file .eml kèm CSV thật.');
  const compiled = await compileRfc2822Email({
    fromEmail: 'quangsicmedia@gmail.com',
    toEmail: cleanTo,
    subject: finalSubject,
    note: finalNote,
    attachment,
  });

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const emlFileName = `Email_Bao_Cao_${Date.now()}.eml`;
  const emlPath = path.join(REPORTS_DIR, emlFileName);
  fs.writeFileSync(emlPath, compiled.message);

  return {
    ok: true,
    deliveryMode: 'EML_PACKAGE_READY',
    messageId: compiled.messageId,
    toEmail: cleanTo,
    attachmentName: attachment.fileName,
    attachmentBytes: attachment.buffer.length,
    emlFileName,
    emlDownloadUrl: `/api/email/eml/${emlFileName}`,
    message: `Đã đóng gói hoàn chỉnh Email chuẩn RFC-2822 đính kèm sẵn file ${attachment.fileName} (${attachment.buffer.length} bytes) cho ${cleanTo}. Bạn có thể cấu hình Gmail OAuth2, nhập Gmail SMTP hoặc tải file .eml để mở ngay!`,
  };
}
