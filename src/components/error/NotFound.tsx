import { Button, Text, Title } from '@mantine/core';
import { IconMapQuestion } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import classes from '@src/components/error/ErrorPage.module.css';

export const NotFound = () => {
  const { t } = useTranslation();

  return (
    <section className={classes.root}>
      <span className={classes.icon} aria-hidden>
        <IconMapQuestion size={28} stroke={1.75} />
      </span>
      <Title order={1} size="h2">
        {t('not_found_title', 'There is nothing here')}
      </Title>
      <Text className={classes.text}>
        {t('not_found_text', 'The address may be wrong, or this was deleted or is not shared with you.')}
      </Text>
      <Button component={Link} to="/" replace>
        {t('not_found_home', 'Back to your trips')}
      </Button>
    </section>
  );
};
