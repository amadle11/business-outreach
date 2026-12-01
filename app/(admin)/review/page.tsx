import { redirect } from "next/navigation";
export default function Review() {
  redirect("/pipeline?stage=recommended");
}
