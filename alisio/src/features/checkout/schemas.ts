import { z } from "zod";
import { emailSchema } from "@/lib/validators/common";
import { isValidCpf, phoneSchema } from "@/lib/validators/br";
import { onlyDigits } from "@/lib/format";

export const travelerInputSchema = z
  .object({
    type: z.enum(["ADULT", "CHILD", "INFANT"]),
    firstName: z.string().trim().min(2, "Informe o nome").max(60).regex(/^[\p{L} '-]+$/u, "Use apenas letras"),
    lastName: z.string().trim().min(2, "Informe o sobrenome").max(60).regex(/^[\p{L} '-]+$/u, "Use apenas letras"),
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida"),
    gender: z.enum(["MALE", "FEMALE", "OTHER"]),
    nationality: z.string().trim().length(2).toUpperCase().default("BR"),
    documentType: z.enum(["CPF", "RG", "PASSPORT", "OTHER"]),
    documentNumber: z.string().trim().min(4, "Documento inválido").max(30),
    documentExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("").transform(() => undefined)),
    saveToProfile: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()).optional(),
  })
  .superRefine((t, ctx) => {
    if (t.documentType === "CPF" && !isValidCpf(onlyDigits(t.documentNumber))) ctx.addIssue({ code: "custom", path: ["documentNumber"], message: "CPF inválido" });
    if (t.documentType === "PASSPORT" && !t.documentExpiry) ctx.addIssue({ code: "custom", path: ["documentExpiry"], message: "Informe a validade do passaporte" });
    if (t.birthDate > new Date().toISOString().slice(0, 10)) ctx.addIssue({ code: "custom", path: ["birthDate"], message: "Data de nascimento inválida" });
  });
export type TravelerInput = z.infer<typeof travelerInputSchema>;

export const placeOrderSchema = z.object({
  idempotencyKey: z.string().uuid(),
  travelers: z.array(travelerInputSchema).min(1).max(9),
  contact: z.object({ name: z.string().trim().min(3, "Informe o nome completo").max(120), email: emailSchema, phone: phoneSchema }),
  paymentMethod: z.enum(["PIX", "CREDIT_CARD"]),
  installments: z.coerce.number().int().min(1).max(24).default(1),
  cardToken: z.string().max(500).optional(),
  cardBrand: z.string().max(40).optional(),
  cardLast4: z.string().max(4).optional(),
  paymentMethodId: z.string().max(60).optional(),
  issuerId: z.string().max(60).optional(),
  acceptedTotalCents: z.number().int().min(0),
  acceptTerms: z.literal(true, { error: "Aceite os termos e as regras tarifárias para continuar" }),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
