export default {
  routes: [
    {
      method: "GET",
      path: "/gifts/calls",
      handler: "gift.calls",
      config: {},
    },
    {
      method: "POST",
      path: "/gifts/:id/called",
      handler: "gift.called",
      config: {},
    },
  ],
};
