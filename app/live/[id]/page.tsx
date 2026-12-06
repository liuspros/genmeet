"use client";
import { useEffect } from "react";
import { useParams } from "next/navigation";
import { liveStore } from "@/lib/liveStore";

// The class itself lives in components/LiveHost (mounted once in the root layout) so it can keep playing
// as a small window when someone goes to another page. This page only says which class is open.
export default function LivePage() {
  const { id } = useParams<{ id: string }>();
  useEffect(() => { liveStore.open(id); }, [id]);
  return null;
}
