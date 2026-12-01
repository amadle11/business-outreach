import { redirect } from "next/navigation";
export default function Tracker() {
  redirect("/pipeline?stage=reached");
}
