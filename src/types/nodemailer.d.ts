/** The package has no types of its own. This is the small part we use. */
declare module "nodemailer" {
  export function createTransport(options: { url: string; connectionTimeout?: number; greetingTimeout?: number; socketTimeout?: number }): {
    sendMail(mail: { from: string; to: string; subject: string; text: string }): Promise<unknown>;
  };
}
