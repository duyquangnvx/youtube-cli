import glossaryTerms from "./rules/glossary-terms.js";
import noComments from "./rules/no-comments.js";
import noProcessEnv from "./rules/no-process-env.js";
import relativeImportTs from "./rules/relative-import-ts.js";
import requireDisableDescription from "./rules/require-disable-description.js";

export default {
  meta: { name: "local" },
  rules: {
    "glossary-terms": glossaryTerms,
    "no-comments": noComments,
    "no-process-env": noProcessEnv,
    "relative-import-ts": relativeImportTs,
    "require-disable-description": requireDisableDescription,
  },
};
