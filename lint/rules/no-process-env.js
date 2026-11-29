const rule = {
  meta: {
    type: "problem",
    messages: {
      direct:
        "Read configuration from src/env.ts, which validates the environment with Zod at startup. Add this variable to the schema there and import `env` instead of reading process.env.",
    },
  },
  create(context) {
    if (context.filename.replaceAll("\\", "/").endsWith("/src/env.ts")) return {};
    return {
      MemberExpression(node) {
        if (
          node.object.type === "Identifier" &&
          node.object.name === "process" &&
          !node.computed &&
          node.property.name === "env"
        ) {
          context.report({ node, messageId: "direct" });
        }
      },
    };
  },
};
export default rule;
