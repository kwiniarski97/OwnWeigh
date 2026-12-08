/** Every value of a measurement session, joined onto one wrapping title. */
export function measurementTitle(
  values: { typeId: string; valueCm: number }[],
  label: (typeId: string, valueCm: number) => string,
): string {
  return values.map((v) => label(v.typeId, v.valueCm)).join(' · ');
}
