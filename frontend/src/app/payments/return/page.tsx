import {PaymentStatus} from "./payment-status";

export const metadata = {title: "Статус платежа", robots: {index: false}};

export default async function Page({searchParams}: {searchParams: Promise<{session?: string}>}) {
  const {session} = await searchParams;
  return <PaymentStatus id={typeof session === "string" ? session : ""}/>;
}
