// Remains disabled until the live signing secret has been saved and verified.
export default async function() {
  return Response.json({error:'Live subscription notifications are not configured.'},{
    status:503,headers:{'Cache-Control':'no-store'},
  });
}
