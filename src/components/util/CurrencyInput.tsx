import { NumberInput, rem, Select } from '@mantine/core';

import { currencyCodes } from '@src/components/util/currencyCodes.ts';

export const CurrencyInput = ({
  currencyCodeKey,
  costKey,
  costProps,
  currencyCodeProps,
  label,
  description,
}: {
  currencyCodeKey: string;
  costKey: string;
  costProps: any;
  currencyCodeProps: any;
  label: string;
  description: string;
  maxWidth?: number;
}) => {
  const select = (
    <Select
      key={currencyCodeKey}
      aria-label="Currency"
      {...currencyCodeProps}
      data={currencyCodes}
      searchable
      rightSectionWidth={24}
      withCheckIcon={false}
      styles={{
        input: {
          fontWeight: 500,
          borderTopLeftRadius: 0,
          borderBottomLeftRadius: 0,
          width: rem(92),
          paddingInline: `${rem(10)} ${rem(24)}`,
        },
      }}
    />
  );

  return (
    <NumberInput
      type="number"
      placeholder=""
      label={label}
      description={description}
      rightSection={select}
      rightSectionWidth={92}
      key={costKey}
      allowNegative={false}
      allowDecimal={true}
      allowLeadingZeros={false}
      decimalScale={2}
      // maw={rem(maxWidth)}
      {...costProps}
    />
  );
};
