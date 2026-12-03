export type TicketSummary = {
  id: string;
  subject: string;
  status: string;
  priority: string;
  created_at: string;
  updated_at: string;
  messageCount: number;
  lastMessageAt: string | null;
};

export type TicketMessage = {
  id: string;
  body: string;
  author_name: string | null;
  is_internal: boolean;
  created_at: string;
};

export type TicketAttachment = {
  id: string;
  file_name: string;
  content_type: string | null;
  size_bytes: number;
  created_at: string;
  url: string | null;
};

export type TicketCsat = {
  rating: number;
  comment: string | null;
  created_at: string;
};

export async function getTickets(admin: any, orgId: string): Promise<TicketSummary[]> {
  const { data: tickets, error } = await admin
    .from("support_tickets")
    .select("id,subject,status,priority,created_at,updated_at")
    .eq("org_id", orgId)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  const ids = (tickets ?? []).map((ticket: any) => ticket.id);
  const { data: messages } = ids.length
    ? await admin.from("support_ticket_messages").select("ticket_id,created_at").in("ticket_id", ids).eq("is_internal", false)
    : { data: [] };
  const grouped = new Map<string, { count: number; last: string | null }>();
  for (const message of (messages ?? []) as any[]) {
    const entry = grouped.get(message.ticket_id) ?? { count: 0, last: null };
    entry.count += 1;
    if (!entry.last || message.created_at > entry.last) entry.last = message.created_at;
    grouped.set(message.ticket_id, entry);
  }
  return (tickets ?? []).map((ticket: any) => {
    const meta = grouped.get(ticket.id) ?? { count: 0, last: null };
    return { ...ticket, messageCount: meta.count, lastMessageAt: meta.last };
  });
}

export async function getTicketDetail(admin: any, orgId: string, ticketId: string): Promise<{
  ticket: any | null;
  messages: TicketMessage[];
  attachments: TicketAttachment[];
  csat: TicketCsat | null;
}> {
  const { data: ticket, error } = await admin
    .from("support_tickets")
    .select("id,subject,body,status,priority,tags,created_at,updated_at,support_ticket_csat(rating,comment,created_at)")
    .eq("id", ticketId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) throw error;
  if (!ticket) return { ticket: null, messages: [], attachments: [], csat: null };

  const [{ data: messages, error: messageError }, { data: attachments }] = await Promise.all([
    admin.from("support_ticket_messages")
      .select("id,body,author_name,is_internal,created_at")
      .eq("ticket_id", ticketId)
      .eq("is_internal", false)
      .order("created_at", { ascending: true }),
    admin.from("support_attachments")
      .select("id,file_name,content_type,size_bytes,created_at,storage_path")
      .eq("ticket_id", ticketId)
      .eq("org_id", orgId)
      .order("created_at", { ascending: false }),
  ]);
  if (messageError) throw messageError;

  const withUrls = await Promise.all((attachments ?? []).map(async (file: any) => {
    const { data: signed } = await admin.storage.from("support-attachments").createSignedUrl(file.storage_path, 3600);
    return {
      id: file.id,
      file_name: file.file_name,
      content_type: file.content_type,
      size_bytes: Number(file.size_bytes),
      created_at: file.created_at,
      url: signed?.signedUrl ?? null,
    };
  }));

  const csatRelation = (ticket as any).support_ticket_csat;
  const csat = Array.isArray(csatRelation) ? csatRelation[0] ?? null : csatRelation ?? null;
  return { ticket, messages: (messages ?? []) as TicketMessage[], attachments: withUrls, csat };
}
