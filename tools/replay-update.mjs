// A modes patch only changes the checker's code. Keep the template, tags and
// every other parameter on the site stack, including the pitch pages package.
export function replayUpdate(existing, key, engines) {
  const parameters = existing?.Parameters ?? [];
  const value = (name) =>
    parameters.find((p) => p.ParameterKey === name)?.ParameterValue;
  if (!value("ReelsCodeKey") || !key || value("ReelEngines") !== engines)
    throw new Error(
      "Replay-only needs a deployed checker with the same engine list",
    );
  return {
    UsePreviousTemplate: true,
    Parameters: parameters.map(({ ParameterKey }) =>
      ParameterKey === "ReelsCodeKey"
        ? { ParameterKey, ParameterValue: key }
        : { ParameterKey, UsePreviousValue: true },
    ),
  };
}

// Validate the actual change set on apply as well as plan. Refuse additional
// pages of changes, replacements and changes to other Lambda properties.
export function replayCodeOnly({ Changes, NextToken }) {
  const change = Changes?.[0]?.ResourceChange;
  return (
    !NextToken &&
    Changes?.length === 1 &&
    change?.Action === "Modify" &&
    change.LogicalResourceId === "ReelsFunction" &&
    change.ResourceType === "AWS::Lambda::Function" &&
    change.Replacement === "False" &&
    !!change.Details?.length &&
    change.Details.every(
      ({ Target }) =>
        Target?.Attribute === "Properties" && Target.Name === "Code",
    )
  );
}
