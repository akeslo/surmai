import { Button, Text, Title } from '@mantine/core';
import { IconCloudX } from '@tabler/icons-react';

import classes from '@src/components/error/ErrorPage.module.css';

export function ServerError() {
  return (
    <section className={classes.root}>
      <span className={classes.icon} aria-hidden>
        <IconCloudX size={28} stroke={1.75} />
      </span>
      <Title order={1} size="h2">
        Something bad just happened...
      </Title>
      <Text className={classes.text}>
        This page could not be shown. Your trips are safe. The browser&apos;s console says what went wrong.
      </Text>
      <Button onClick={() => window.location.reload()}>Refresh the page</Button>
    </section>
  );
}
